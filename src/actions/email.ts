"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { getSettings } from "@/actions/settings";
import { addMessage } from "@/actions/inbox";
import {
  bodyToHtml,
  deliverEmail,
  emailConfigured,
  resolveFrom,
  resolveReplyTo,
  sendEmail,
} from "@/lib/email";
import { isGmailConnected } from "@/lib/gmail";
import { buildContext, renderTemplate } from "@/lib/email-vars";
import type {
  EmailTemplate,
  Lead,
  MessageThread,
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

// Send a free-form email to the guest on a thread, then log it as a 'sent'
// message + an email_sends row. Returns an error string instead of throwing so
// the UI can toast it.
export async function sendToThread(
  threadId: string,
  subject: string,
  body: string,
): Promise<SendOutcome> {
  const owner = await currentOwner();
  const s = await getSettings();
  const gmailOn = await isGmailConnected(owner);
  // When Gmail is connected we send from that mailbox; otherwise we need a
  // configured Resend key + a resolvable sender (custom or Tier 0 platform).
  if (!gmailOn) {
    if (!emailConfigured())
      return { ok: false, error: "Email isn't configured yet (no API key)." };
    if (!resolveFrom(s))
      return { ok: false, error: "Set a sender address in Settings → Email." };
  }

  const { data: threadRow } = await supabase
    .from("message_threads")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", threadId)
    .maybeSingle();
  const thread = threadRow as MessageThread | null;
  if (!thread) return { ok: false, error: "Conversation not found." };
  if (!thread.guest_email)
    return { ok: false, error: "Add the guest's email to this conversation first." };

  // Ensure a reply token so future inbound replies can route back here, and
  // keep the conversation subject current.
  let token = thread.reply_token;
  if (!token) token = crypto.randomUUID().replace(/-/g, "");
  await supabase
    .from("message_threads")
    .update({ reply_token: token, subject })
    .eq("owner_id", owner)
    .eq("id", threadId);

  const res = await deliverEmail(owner, {
    to: thread.guest_email,
    subject,
    html: bodyToHtml(body, s.company_name),
    settings: s,
    replyToToken: token,
    gmailThreadId: thread.gmail_thread_id,
  });

  // Record the Gmail conversation id so replies thread back to this record.
  if (
    res.via === "gmail" &&
    res.gmailThreadId &&
    res.gmailThreadId !== thread.gmail_thread_id
  ) {
    await supabase
      .from("message_threads")
      .update({ gmail_thread_id: res.gmailThreadId })
      .eq("owner_id", owner)
      .eq("id", threadId);
  }

  // Audit every attempt; only mirror successful sends into the conversation.
  await supabase.from("email_sends").insert({
    owner_id: owner,
    reservation_id: thread.reservation_id,
    thread_id: threadId,
    to_email: thread.guest_email,
    subject,
    body,
    status: res.error ? "failed" : "sent",
    provider_id: res.id,
    error: res.error,
  });

  if (res.error) return { ok: false, error: res.error };

  await addMessage(threadId, "sent", body);
  revalidatePath("/inbox");
  return { ok: true };
}

// Start a brand-new email conversation: create the thread, then send. Returns
// the new thread id so the UI can open it.
export async function startConversation(input: {
  guestEmail: string;
  guestName?: string | null;
  reservationId?: string | null;
  propertyId?: string | null;
  channel?: string | null;
  subject: string;
  body: string;
}): Promise<{ ok: boolean; threadId?: string; error?: string }> {
  if (!input.guestEmail.trim())
    return { ok: false, error: "Add a recipient email." };
  const owner = await currentOwner();
  const reply_token = crypto.randomUUID().replace(/-/g, "");
  const { data, error } = await supabase
    .from("message_threads")
    .insert({
      owner_id: owner,
      guest_email: input.guestEmail.trim(),
      guest_name: input.guestName ?? null,
      reservation_id: input.reservationId ?? null,
      property_id: input.propertyId ?? null,
      channel: input.channel ?? "Direct",
      subject: input.subject,
      reply_token,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  const threadId = data.id as string;
  const res = await sendToThread(threadId, input.subject, input.body);
  revalidatePath("/inbox");
  return res.ok
    ? { ok: true, threadId }
    : { ok: false, threadId, error: res.error };
}

// Render a template against a reservation (for the compose-new picker, before a
// thread exists).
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

// Render a template against a thread's linked reservation/property, for the
// composer's template picker. Returns subject + body with {tokens} resolved.
export async function renderTemplateForThread(
  threadId: string,
  templateId: string,
): Promise<{ subject: string; body: string } | null> {
  const owner = await currentOwner();
  const [{ data: tplRow }, { data: threadRow }, settings] = await Promise.all([
    supabase.from("email_templates").select("*").eq("owner_id", owner).eq("id", templateId).maybeSingle(),
    supabase.from("message_threads").select("*").eq("owner_id", owner).eq("id", threadId).maybeSingle(),
    getSettings(),
  ]);
  const tpl = tplRow as EmailTemplate | null;
  const thread = threadRow as MessageThread | null;
  if (!tpl || !thread) return null;

  let reservation: Reservation | null = null;
  let property: Property | null = null;
  if (thread.reservation_id) {
    const { data } = await supabase
      .from("reservations")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", thread.reservation_id)
      .maybeSingle();
    reservation = (data as Reservation) ?? null;
  }
  const propertyId = reservation?.property_id ?? thread.property_id;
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

// Render a template against a lead's linked reservation/property, for the
// conversation composer's template picker. The lead analog of
// renderTemplateForThread. Returns subject + body with {tokens} resolved.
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
