import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { bodyToHtml, deliverEmail } from "@/lib/email";
import { supabase } from "@/lib/supabase";
import type { Settings } from "@/lib/types";

// Send + audit. deliverEmail() reports failure by *returning* an error rather
// than throwing (an unset RESEND_API_KEY, an unresolvable From, a Resend
// rejection), so a caller that ignores the result loses the failure entirely —
// which is exactly how booking-request notifications went missing. Every send
// routed through here leaves an email_sends row saying sent or failed, so
// "did that email go out?" is always answerable from the database.
export async function sendAudited(args: {
  ownerId: string;
  to: string;
  subject: string;
  body: string; // plain text; wrapped in the standard HTML shell
  settings: Settings;
  leadId?: string | null;
  reservationId?: string | null;
  replyToToken?: string | null;
}): Promise<{ ok: boolean; error: string | null }> {
  const { ownerId, to, subject, body, settings } = args;
  let id: string | null = null;
  let error: string | null = null;
  try {
    const res = await deliverEmail(ownerId, {
      to,
      subject,
      html: bodyToHtml(body, settings.company_name),
      settings: {
        from_email: settings.from_email,
        from_name: settings.from_name,
        company_name: settings.company_name,
        inbound_domain: settings.inbound_domain,
        reply_to: settings.reply_to,
      },
      replyToToken: args.replyToToken ?? null,
    });
    id = res.id;
    error = res.error;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  // The audit row is best-effort — a logging failure must not mask the send
  // result the caller is about to act on.
  try {
    await supabase.from("email_sends").insert({
      owner_id: ownerId,
      lead_id: args.leadId ?? null,
      reservation_id: args.reservationId ?? null,
      to_email: to,
      subject,
      body,
      status: error ? "failed" : "sent",
      provider_id: id,
      error,
    });
  } catch (e) {
    console.warn("sendAudited: audit row failed:", e);
  }

  if (error) console.warn(`sendAudited: "${subject}" to ${to} failed: ${error}`);
  return { ok: !error, error };
}

// The operator's own account (Clerk) address — where "something needs you"
// notifications go. null when Clerk can't be reached or the user has no email.
export async function operatorEmail(ownerId: string): Promise<string | null> {
  try {
    const client = await clerkClient();
    const user = await client.users.getUser(ownerId);
    return (
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)
        ?.emailAddress ??
      user.emailAddresses[0]?.emailAddress ??
      null
    );
  } catch (e) {
    console.warn("operatorEmail failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

// Email the owner at their account (Clerk) address using their configured sender.
// Kept here so any action can ping the operator. Fail-soft: a notification must
// never break the action that triggered it — but it is now audited, so a silent
// failure still leaves a trace in email_sends.
export async function notifyOwner(
  ownerId: string,
  settings: Settings,
  subject: string,
  text: string,
  leadId?: string | null,
): Promise<void> {
  const to = await operatorEmail(ownerId);
  if (!to) return;
  await sendAudited({
    ownerId,
    to,
    subject,
    body: text,
    settings,
    leadId: leadId ?? null,
  });
}
