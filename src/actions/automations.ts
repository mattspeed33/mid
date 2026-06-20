"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { appendLeadMessage } from "@/actions/conversation";
import { logEvent } from "@/actions/events";
import { bodyToHtml, deliverEmail, emailConfigured, resolveFrom } from "@/lib/email";
import { isGmailConnected } from "@/lib/gmail";
import { newToken } from "@/lib/lead-context";
import { buildContext, renderTemplate } from "@/lib/email-vars";
import {
  DEFAULT_SETTINGS,
  type Automation,
  type EmailTemplate,
  type Lead,
  type Property,
  type Reservation,
  type Settings,
} from "@/lib/types";

/* ---------- CRUD ---------- */

export async function listAutomations(): Promise<Automation[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("automations")
      .select("*")
      .eq("owner_id", owner)
      .order("created_at", { ascending: true });
    if (error) {
      console.warn("listAutomations skipped:", error.message);
      return [];
    }
    return (data ?? []) as Automation[];
  } catch (err) {
    console.warn("listAutomations failed:", err);
    return [];
  }
}

export async function createAutomation(): Promise<Automation> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("automations")
    .insert({ owner_id: owner, name: "New automation", trigger: "before_check_in", offset_days: 1 })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
  return data as Automation;
}

export async function updateAutomation(
  id: string,
  patch: Partial<
    Pick<
      Automation,
      | "name"
      | "enabled"
      | "template_id"
      | "trigger"
      | "offset_days"
      | "filter_platform"
      | "filter_property_id"
    >
  >,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("automations")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
}

export async function deleteAutomation(id: string): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("automations")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
}

/* ---------- the engine (called by the daily cron) ---------- */

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface AutomationRunResult {
  sent: number;
  skipped: number;
  errors: string[];
}

// Read an owner's settings without a session (the cron has no currentOwner()).
async function ownerSettings(owner: string): Promise<Settings> {
  const { data } = await supabase
    .from("settings")
    .select("*")
    .eq("owner_id", owner)
    .maybeSingle();
  return { ...DEFAULT_SETTINGS, ...((data as Partial<Settings>) ?? {}) };
}

// Evaluate every enabled automation (across ALL owners) against today's
// reservations and send any due templated emails (deduped via email_sends).
// Every query is scoped to the automation's owner. Safe to run repeatedly.
export async function runDueAutomations(): Promise<AutomationRunResult> {
  const result: AutomationRunResult = { sent: 0, skipped: 0, errors: [] };

  const { data: autoRows } = await supabase
    .from("automations")
    .select("*")
    .eq("enabled", true);
  const today = todayIso();
  const settingsCache = new Map<string, Settings>();

  for (const a of (autoRows ?? []) as Automation[]) {
    if (!a.template_id) continue;
    const owner = a.owner_id;

    let settings = settingsCache.get(owner);
    if (!settings) {
      settings = await ownerSettings(owner);
      settingsCache.set(owner, settings);
    }
    // Gmail (Tier 1) sends from the owner's mailbox; otherwise Tier 0/custom
    // via Resend needs a key + a resolvable sender. Skip owners with neither.
    const gmailOn = await isGmailConnected(owner);
    if (!gmailOn && (!emailConfigured() || !resolveFrom(settings))) continue;

    const { data: tpl } = await supabase
      .from("email_templates")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", a.template_id)
      .maybeSingle();
    const template = tpl as EmailTemplate | null;
    if (!template || !template.enabled) continue;

    const column = a.trigger === "before_check_out" ? "check_out" : "check_in";
    const targetDate =
      a.trigger === "on_check_in" ? today : addDaysIso(today, a.offset_days);

    let q = supabase
      .from("reservations")
      .select("*")
      .eq("owner_id", owner)
      .eq(column, targetDate)
      .not("guest_email", "is", null);
    if (a.filter_property_id) q = q.eq("property_id", a.filter_property_id);
    if (a.filter_platform) q = q.eq("platform", a.filter_platform);
    const { data: resRows } = await q;

    for (const r of (resRows ?? []) as Reservation[]) {
      try {
        const { data: dupe } = await supabase
          .from("email_sends")
          .select("id")
          .eq("owner_id", owner)
          .eq("automation_id", a.id)
          .eq("reservation_id", r.id)
          .limit(1);
        if (dupe && dupe.length) {
          result.skipped += 1;
          continue;
        }

        let property: Property | null = null;
        if (r.property_id) {
          const { data } = await supabase
            .from("properties")
            .select("*")
            .eq("owner_id", owner)
            .eq("id", r.property_id)
            .maybeSingle();
          property = (data as Property) ?? null;
        }

        // find or create the guest's conversation (lead) for this reservation
        const { data: leadRows } = await supabase
          .from("leads")
          .select("*")
          .eq("owner_id", owner)
          .eq("reservation_id", r.id)
          .order("created_at", { ascending: true })
          .limit(1);
        let lead = (leadRows?.[0] as Lead) ?? null;
        if (!lead) {
          const { data: created } = await supabase
            .from("leads")
            .insert({
              owner_id: owner,
              stage: "active",
              source: r.platform,
              reservation_id: r.id,
              guest_name: r.guest_name,
              guest_email: r.guest_email,
              property_id: r.property_id,
              reply_token: newToken(),
              auto_engage: false, // booked-guest ops comms — not AI-driven outreach
            })
            .select("*")
            .single();
          lead = created as Lead;
        }

        const ctx = buildContext({ reservation: r, property, settings });
        const subject = renderTemplate(template.subject, ctx);
        const body = renderTemplate(template.body, ctx);

        const sendRes = await deliverEmail(owner, {
          to: r.guest_email as string,
          subject,
          html: bodyToHtml(body, settings.company_name),
          settings,
          replyToToken: lead.reply_token,
          gmailThreadId: lead.gmail_thread_id,
        });

        if (
          sendRes.via === "gmail" &&
          sendRes.gmailThreadId &&
          sendRes.gmailThreadId !== lead.gmail_thread_id
        ) {
          await supabase
            .from("leads")
            .update({ gmail_thread_id: sendRes.gmailThreadId })
            .eq("owner_id", owner)
            .eq("id", lead.id);
        }

        await supabase.from("email_sends").insert({
          owner_id: owner,
          reservation_id: r.id,
          lead_id: lead.id,
          automation_id: a.id,
          template_id: template.id,
          to_email: r.guest_email,
          subject,
          body,
          status: sendRes.error ? "failed" : "sent",
          provider_id: sendRes.id,
          error: sendRes.error,
        });

        if (sendRes.error) {
          result.errors.push(`${a.name} → ${r.guest_email}: ${sendRes.error}`);
          continue;
        }

        await appendLeadMessage(owner, lead.id, "out", body, {
          aiGenerated: false,
          posted: true,
        });
        await logEvent({
          ownerId: owner,
          recordType: "reservation",
          recordId: r.id,
          verb: "sent",
          detail: `Sent "${a.name}"`,
          actor: "Automation",
        });
        result.sent += 1;
      } catch (e) {
        result.errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  }

  revalidatePath("/inbox");
  return result;
}
