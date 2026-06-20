"use server";

import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { getSettings } from "@/actions/settings";
import {
  bodyToHtml,
  emailConfigured,
  resolveFrom,
  resolveReplyTo,
  sendEmail,
} from "@/lib/email";
import { buildContext, renderTemplate } from "@/lib/email-vars";
import type {
  EmailTemplate,
  Lead,
  Property,
  Reservation,
} from "@/lib/types";

export interface SendOutcome {
  ok: boolean;
  error?: string;
}

// Whether email sending is wired up (key + a sender address). Used by the UI to
// show a "not configured" state.
export async function emailStatus(): Promise<{
  configured: boolean;
  hasSender: boolean;
}> {
  const s = await getSettings();
  // hasSender is true when either a custom sender or the platform sender (Tier 0)
  // is available.
  return { configured: emailConfigured(), hasSender: !!resolveFrom(s) };
}

// Render a template against a reservation (for the compose-new picker, before a
// conversation exists).
export async function renderTemplateForReservation(
  reservationId: string,
  templateId: string,
): Promise<{ subject: string; body: string } | null> {
  const owner = await currentOwner();
  const [{ data: tplRow }, { data: resRow }, settings] = await Promise.all([
    supabase.from("email_templates").select("*").eq("owner_id", owner).eq("id", templateId).maybeSingle(),
    supabase.from("reservations").select("*").eq("owner_id", owner).eq("id", reservationId).maybeSingle(),
    getSettings(),
  ]);
  const tpl = tplRow as EmailTemplate | null;
  const reservation = (resRow as Reservation) ?? null;
  if (!tpl) return null;
  let property: Property | null = null;
  if (reservation?.property_id) {
    const { data } = await supabase
      .from("properties")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", reservation.property_id)
      .maybeSingle();
    property = (data as Property) ?? null;
  }
  const ctx = buildContext({ reservation, property, settings });
  return {
    subject: renderTemplate(tpl.subject, ctx),
    body: renderTemplate(tpl.body, ctx),
  };
}

// Render a template against a lead's linked reservation/property, for the
// conversation composer's template picker. Returns subject + body with {tokens}
// resolved.
export async function renderTemplateForLead(
  leadId: string,
  templateId: string,
): Promise<{ subject: string; body: string } | null> {
  const owner = await currentOwner();
  const [{ data: tplRow }, { data: leadRow }, settings] = await Promise.all([
    supabase.from("email_templates").select("*").eq("owner_id", owner).eq("id", templateId).maybeSingle(),
    supabase.from("leads").select("*").eq("owner_id", owner).eq("id", leadId).maybeSingle(),
    getSettings(),
  ]);
  const tpl = tplRow as EmailTemplate | null;
  const lead = leadRow as Lead | null;
  if (!tpl || !lead) return null;

  let reservation: Reservation | null = null;
  let property: Property | null = null;
  if (lead.reservation_id) {
    const { data } = await supabase
      .from("reservations")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", lead.reservation_id)
      .maybeSingle();
    reservation = (data as Reservation) ?? null;
  }
  const propertyId = reservation?.property_id ?? lead.property_id;
  if (propertyId) {
    const { data } = await supabase
      .from("properties")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", propertyId)
      .maybeSingle();
    property = (data as Property) ?? null;
  }

  const ctx = buildContext({ reservation, property, settings });
  return {
    subject: renderTemplate(tpl.subject, ctx),
    body: renderTemplate(tpl.body, ctx),
  };
}

// One-off test send (Settings → Email "Send test").
export async function sendTest(to: string): Promise<SendOutcome> {
  const s = await getSettings();
  const from = resolveFrom(s);
  if (!emailConfigured())
    return { ok: false, error: "Email isn't configured yet (no API key)." };
  if (!from)
    return { ok: false, error: "Set a sender address first." };
  const res = await sendEmail({
    to,
    subject: `Test from ${s.company_name}`,
    html: bodyToHtml(
      "This is a test email from your Modernova setup. If you received it, sending works. ✅",
      s.company_name,
    ),
    from,
    replyTo: resolveReplyTo(s, null),
  });
  return res.error ? { ok: false, error: res.error } : { ok: true };
}
