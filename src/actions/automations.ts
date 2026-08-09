"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { appendLeadMessage } from "@/actions/conversation";
import { logEvent } from "@/actions/events";
import { generateCheckoutLink } from "@/actions/stripe";
import { generateLease } from "@/actions/leases";
import { generateIntakeLink } from "@/actions/guest-intake";
import { bodyToHtml, deliverEmail, emailConfigured, resolveFrom } from "@/lib/email";
import { isGmailConnected } from "@/lib/gmail";
import { findOrCreateLeadForReservation, loadProperty } from "@/lib/lead-context";
import { buildContext, renderTemplate } from "@/lib/email-vars";
import {
  DATE_AUTOMATION_TRIGGERS,
  DEFAULT_SETTINGS,
  type Automation,
  type AutomationAction,
  type EmailTemplate,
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
      | "actions"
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

// Can this owner send at all? Gmail (Tier 1) sends from the owner's mailbox;
// otherwise Tier 0/custom via Resend needs a key plus a resolvable sender.
async function canSend(owner: string, settings: Settings): Promise<boolean> {
  if (await isGmailConnected(owner)) return true;
  return emailConfigured() && !!resolveFrom(settings);
}

type SendOutcome =
  | { status: "sent" }
  | { status: "skipped" } // already sent for this (automation, reservation)
  | { status: "error"; error: string };

// One automated send: dedupe, render, deliver, audit, thread, log.
//
// Shared by the daily cron (runDueAutomations) and the approval trigger
// (runApprovalAutomations) so both paths dedupe identically and land in the
// same conversation — the unique index on email_sends (automation_id,
// reservation_id) is what makes a rule fire at most once per reservation.
async function sendAutomationEmail(
  owner: string,
  automation: Automation,
  template: EmailTemplate,
  reservation: Reservation,
  settings: Settings,
  extra?: { intakeUrl?: string | null },
): Promise<SendOutcome> {
  if (!reservation.guest_email) return { status: "skipped" };

  const { data: dupe } = await supabase
    .from("email_sends")
    .select("id")
    .eq("owner_id", owner)
    .eq("automation_id", automation.id)
    .eq("reservation_id", reservation.id)
    .limit(1);
  if (dupe && dupe.length) return { status: "skipped" };

  const property = await loadProperty(owner, reservation.property_id);

  // The guest's conversation for this reservation — shared with the
  // reservation Messages tab, so both write to the same thread.
  const lead = await findOrCreateLeadForReservation(owner, reservation, property?.name);
  if (!lead) return { status: "error", error: "couldn't open a conversation" };

  const ctx = buildContext({
    reservation,
    property,
    settings,
    intakeUrl: extra?.intakeUrl ?? null,
  });
  const subject = renderTemplate(template.subject, ctx);
  const body = renderTemplate(template.body, ctx);

  const sendRes = await deliverEmail(owner, {
    to: reservation.guest_email,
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
    reservation_id: reservation.id,
    lead_id: lead.id,
    automation_id: automation.id,
    template_id: template.id,
    to_email: reservation.guest_email,
    subject,
    body,
    status: sendRes.error ? "failed" : "sent",
    provider_id: sendRes.id,
    error: sendRes.error,
  });

  if (sendRes.error) return { status: "error", error: sendRes.error };

  await appendLeadMessage(owner, lead.id, "out", body, {
    aiGenerated: false,
    posted: true,
  });
  await logEvent({
    ownerId: owner,
    recordType: "reservation",
    recordId: reservation.id,
    verb: "sent",
    detail: `Sent "${automation.name}"`,
    actor: "Automation",
  });
  return { status: "sent" };
}

// Evaluate every enabled automation (across ALL owners) against today's
// reservations and send any due templated emails (deduped via email_sends).
// Every query is scoped to the automation's owner. Safe to run repeatedly.
export async function runDueAutomations(): Promise<AutomationRunResult> {
  const result: AutomationRunResult = { sent: 0, skipped: 0, errors: [] };

  // Date-based rules only — on_booking_approved fires inline from the approval,
  // not on a schedule, and would otherwise match nothing here anyway.
  const { data: autoRows } = await supabase
    .from("automations")
    .select("*")
    .eq("enabled", true)
    .in("trigger", [...DATE_AUTOMATION_TRIGGERS]);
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
    if (!(await canSend(owner, settings))) continue;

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
        const outcome = await sendAutomationEmail(owner, a, template, r, settings);
        if (outcome.status === "sent") result.sent += 1;
        else if (outcome.status === "skipped") result.skipped += 1;
        else result.errors.push(`${a.name} → ${r.guest_email}: ${outcome.error}`);
      } catch (e) {
        result.errors.push(e instanceof Error ? e.message : String(e));
      }
    }
  }

  revalidatePath("/inbox");
  return result;
}

/* ---------- the approval trigger (fired inline by approveBookingRequest) ---------- */

export interface ApprovalRunResult {
  ran: boolean; // an enabled rule matched this reservation
  emailed: boolean; // the rule's template actually went out
  errors: string[];
}

const ACTION_LABEL: Record<AutomationAction, string> = {
  payment_link: "Payment link",
  lease: "Lease",
  intake: "Guest-details form",
};

// Run every enabled on_booking_approved rule for a freshly approved booking.
//
// Unlike runDueAutomations this runs inside the operator's request, which is
// why it can call generateCheckoutLink / generateLease directly — those are
// currentOwner()-scoped and would throw from the cron. Approval is always
// operator-initiated, so that holds; do not reuse this from a session-less
// caller without reworking those two calls.
//
// Every action is isolated: a missing Stripe key must not stop the lease from
// generating, and none of it may fail the approval that triggered it.
export async function runApprovalAutomations(
  owner: string,
  reservationId: string,
  // Set only when running outside a session (the Slack approve button). The
  // three generators below are currentOwner()-scoped, so they need the same
  // trusted id threaded down or they'd throw and the guest would get a
  // confirmation email with no links in it.
  ownerId?: string,
): Promise<ApprovalRunResult> {
  const result: ApprovalRunResult = { ran: false, emailed: false, errors: [] };

  const { data: autoRows, error: autoErr } = await supabase
    .from("automations")
    .select("*")
    .eq("owner_id", owner)
    .eq("enabled", true)
    .eq("trigger", "on_booking_approved");
  if (autoErr) {
    // Pre-migration, the enum value doesn't exist yet — degrade to "no rules".
    console.warn("runApprovalAutomations skipped:", autoErr.message);
    return result;
  }
  const rules = (autoRows ?? []) as Automation[];
  if (rules.length === 0) return result;

  const { data: resRow } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  let reservation = resRow as Reservation | null;
  if (!reservation) return result;

  const settings = await ownerSettings(owner);

  for (const a of rules) {
    if (a.filter_property_id && a.filter_property_id !== reservation.property_id) continue;
    if (a.filter_platform && a.filter_platform !== reservation.platform) continue;
    result.ran = true;

    // Artifacts first, email last: the template renders their URLs.
    let intakeUrl: string | null = null;
    for (const action of a.actions ?? []) {
      try {
        if (action === "payment_link") {
          const res = await generateCheckoutLink(reservationId, ownerId);
          if (!res.ok) result.errors.push(`${ACTION_LABEL[action]}: ${res.error}`);
        } else if (action === "lease") {
          const res = await generateLease(reservationId, ownerId);
          if (!res.ok) result.errors.push(`${ACTION_LABEL[action]}: ${res.error}`);
        } else if (action === "intake") {
          const res = await generateIntakeLink(reservationId, ownerId);
          if (res.ok && res.url) intakeUrl = res.url;
          else result.errors.push(`${ACTION_LABEL[action]}: ${res.error}`);
        }
      } catch (e) {
        result.errors.push(
          `${ACTION_LABEL[action]}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }

    // Re-read: generateCheckoutLink and generateLease write checkout_url /
    // lease_url straight to the row, not to the copy we're holding.
    const { data: fresh } = await supabase
      .from("reservations")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", reservationId)
      .maybeSingle();
    if (fresh) reservation = fresh as Reservation;

    if (!a.template_id) continue;
    if (!reservation.guest_email) {
      result.errors.push(`${a.name}: no guest email on this reservation`);
      continue;
    }
    if (!(await canSend(owner, settings))) {
      result.errors.push(`${a.name}: email isn't configured yet`);
      continue;
    }

    const { data: tpl } = await supabase
      .from("email_templates")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", a.template_id)
      .maybeSingle();
    const template = tpl as EmailTemplate | null;
    if (!template || !template.enabled) {
      result.errors.push(`${a.name}: its template is missing or turned off`);
      continue;
    }

    try {
      const outcome = await sendAutomationEmail(owner, a, template, reservation, settings, {
        intakeUrl,
      });
      if (outcome.status === "sent") result.emailed = true;
      // A skip means this rule already emailed this reservation — still a
      // delivered email as far as the caller's "don't double-send" check goes.
      else if (outcome.status === "skipped") result.emailed = true;
      else result.errors.push(`${a.name}: ${outcome.error}`);
    } catch (e) {
      result.errors.push(`${a.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  revalidatePath("/inbox");
  revalidatePath(`/reservations/${reservationId}`);
  return result;
}
