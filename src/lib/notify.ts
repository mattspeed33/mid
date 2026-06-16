import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { bodyToHtml, deliverEmail } from "@/lib/email";
import type { Settings } from "@/lib/types";

// Email the owner at their account (Clerk) address using their configured sender.
// Same pattern as the booking-request and connection-expiry notifications; kept
// here so any action can ping the operator. Fail-soft: a notification must never
// break the action that triggered it.
export async function notifyOwner(
  ownerId: string,
  settings: Settings,
  subject: string,
  text: string,
): Promise<void> {
  try {
    const client = await clerkClient();
    const user = await client.users.getUser(ownerId);
    const to =
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)
        ?.emailAddress ?? user.emailAddresses[0]?.emailAddress;
    if (!to) return;
    await deliverEmail(ownerId, {
      to,
      subject,
      html: bodyToHtml(text, settings.company_name),
      settings: {
        from_email: settings.from_email,
        from_name: settings.from_name,
        company_name: settings.company_name,
        inbound_domain: settings.inbound_domain,
        reply_to: settings.reply_to,
      },
      replyToToken: null,
    });
  } catch (e) {
    console.warn("notifyOwner failed:", e instanceof Error ? e.message : e);
  }
}
