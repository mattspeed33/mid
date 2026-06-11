"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { getSettings } from "@/actions/settings";
import { addMessage } from "@/actions/inbox";
import { bodyToHtml, emailConfigured, sendEmail } from "@/lib/email";
import type { MessageThread, Settings } from "@/lib/types";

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
  return { configured: emailConfigured(), hasSender: !!s.from_email };
}

function fromAddress(s: Settings): string | null {
  if (!s.from_email) return null;
  const name = s.from_name || s.company_name || "Modernova";
  return `${name} <${s.from_email}>`;
}

function replyAddress(s: Settings, token: string | null): string | undefined {
  if (s.inbound_domain && token) return `replies+${token}@${s.inbound_domain}`;
  return s.reply_to || undefined;
}

// Send a free-form email to the guest on a thread, then log it as a 'sent'
// message + an email_sends row. Returns an error string instead of throwing so
// the UI can toast it.
export async function sendToThread(
  threadId: string,
  subject: string,
  body: string,
): Promise<SendOutcome> {
  const s = await getSettings();
  const from = fromAddress(s);
  if (!emailConfigured())
    return { ok: false, error: "Email isn't configured yet (no API key)." };
  if (!from)
    return { ok: false, error: "Set a sender address in Settings → Email." };

  const { data: threadRow } = await supabase
    .from("message_threads")
    .select("*")
    .eq("id", threadId)
    .maybeSingle();
  const thread = threadRow as MessageThread | null;
  if (!thread) return { ok: false, error: "Conversation not found." };
  if (!thread.guest_email)
    return { ok: false, error: "Add the guest's email to this conversation first." };

  // Ensure a reply token so future inbound replies can route back here.
  let token = thread.reply_token;
  if (!token) {
    token = crypto.randomUUID().replace(/-/g, "");
    await supabase
      .from("message_threads")
      .update({ reply_token: token })
      .eq("id", threadId);
  }

  const res = await sendEmail({
    to: thread.guest_email,
    subject,
    html: bodyToHtml(body, s.company_name),
    from,
    replyTo: replyAddress(s, token),
  });

  // Audit every attempt; only mirror successful sends into the conversation.
  await supabase.from("email_sends").insert({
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

// One-off test send (Settings → Email "Send test").
export async function sendTest(to: string): Promise<SendOutcome> {
  const s = await getSettings();
  const from = fromAddress(s);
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
    replyTo: s.reply_to || undefined,
  });
  return res.error ? { ok: false, error: res.error } : { ok: true };
}
