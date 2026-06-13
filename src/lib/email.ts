import "server-only";
import { Resend } from "resend";
import { isGmailConnected, sendGmail } from "@/lib/gmail";

// Thin Resend adapter. Sending is inert until RESEND_API_KEY is set (mirrors the
// categorize() fail-soft pattern), so the app runs fine before email is wired.

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

// True when the Tier 0 platform sender is configured (a platform domain the app
// owns). With this set, every owner can send/receive without any setup of their
// own — mail goes from the platform domain with token-based reply routing.
export function platformEmailConfigured(): boolean {
  return !!process.env.PLATFORM_FROM_EMAIL && !!process.env.RESEND_API_KEY;
}

// Resolve the From header: an owner's own verified sender if they've set one
// (Tier 1/2), else the Tier 0 platform sender showing their company as the
// display name (e.g. "Bright Stays <stays@mail.example.com>"). null only when
// neither is configured.
export function resolveFrom(s: {
  from_email: string | null;
  from_name: string | null;
  company_name: string;
}): string | null {
  if (s.from_email) {
    return `${s.from_name || s.company_name || "Modernova"} <${s.from_email}>`;
  }
  const platform = process.env.PLATFORM_FROM_EMAIL;
  if (platform) {
    return `${s.from_name || s.company_name || "Modernova"} <${platform}>`;
  }
  return null;
}

// Resolve the Reply-To: token-addressed on the owner's custom inbound domain if
// set, else the platform inbound domain (Tier 0). Falls back to a plain reply_to.
export function resolveReplyTo(
  s: { inbound_domain: string | null; reply_to: string | null },
  token: string | null,
): string | undefined {
  const domain = s.inbound_domain || process.env.PLATFORM_INBOUND_DOMAIN || null;
  if (domain && token) return `replies+${token}@${domain}`;
  return s.reply_to || undefined;
}

export interface EmailAttachment {
  filename: string;
  content: string; // base64
  contentType?: string;
}

export interface SendArgs {
  to: string;
  subject: string;
  html: string;
  from: string; // "Name <addr@domain>"
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export interface SendResult {
  id: string | null;
  error: string | null;
}

export async function sendEmail(args: SendArgs): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { id: null, error: "Email not configured (no RESEND_API_KEY)." };
  try {
    const resend = new Resend(key);
    const { data, error } = await resend.emails.send({
      from: args.from,
      to: args.to,
      subject: args.subject,
      html: args.html,
      ...(args.replyTo ? { replyTo: args.replyTo } : {}),
      ...(args.attachments?.length
        ? {
            attachments: args.attachments.map((a) => ({
              filename: a.filename,
              content: a.content, // base64
            })),
          }
        : {}),
    });
    if (error) return { id: null, error: error.message };
    return { id: data?.id ?? null, error: null };
  } catch (e) {
    return { id: null, error: e instanceof Error ? e.message : String(e) };
  }
}

// Resend's email.received webhook payload is metadata-only (no body). Fetch the
// full inbound email by id and return its plain text (falling back to stripped
// HTML). Empty string on any failure so the caller degrades gracefully.
export async function fetchInboundText(emailId: string): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "";
  try {
    const resend = new Resend(key);
    const { data, error } = await resend.emails.receiving.get(emailId);
    if (error || !data) {
      if (error) console.warn("fetchInboundText error:", error.message);
      return "";
    }
    if (typeof data.text === "string" && data.text.trim()) return data.text;
    if (typeof data.html === "string" && data.html.trim()) {
      return data.html.replace(/<[^>]+>/g, " ");
    }
    return "";
  } catch (e) {
    console.warn("fetchInboundText failed:", e instanceof Error ? e.message : String(e));
    return "";
  }
}

interface SenderSettings {
  from_email: string | null;
  from_name: string | null;
  company_name: string;
  inbound_domain: string | null;
  reply_to: string | null;
}

export interface DeliverResult {
  id: string | null;
  error: string | null;
  gmailThreadId: string | null;
  via: "gmail" | "resend";
}

// The send router. If the owner has connected Gmail (Tier 1) → send from their
// real address via the Gmail API (threaded by gmailThreadId; replies thread
// natively, no reply token needed). Otherwise → Resend, with the resolved
// sender (custom or Tier 0 platform) and a token-addressed reply-to.
export async function deliverEmail(
  owner: string,
  args: {
    to: string;
    subject: string;
    html: string;
    settings: SenderSettings;
    replyToToken: string | null;
    gmailThreadId?: string | null;
    attachments?: EmailAttachment[];
  },
): Promise<DeliverResult> {
  if (await isGmailConnected(owner)) {
    const g = await sendGmail(owner, {
      to: args.to,
      subject: args.subject,
      html: args.html,
      fromName:
        args.settings.from_name || args.settings.company_name || "Modernova",
      // Route replies back through the platform inbound webhook (no Gmail read).
      replyTo: resolveReplyTo(args.settings, args.replyToToken),
      gmailThreadId: args.gmailThreadId ?? null,
      attachments: args.attachments,
    });
    return { id: g.id, error: g.error, gmailThreadId: g.threadId, via: "gmail" };
  }
  const res = await sendEmail({
    to: args.to,
    subject: args.subject,
    html: args.html,
    from: resolveFrom(args.settings) ?? "",
    replyTo: resolveReplyTo(args.settings, args.replyToToken),
    attachments: args.attachments,
  });
  return { id: res.id, error: res.error, gmailThreadId: null, via: "resend" };
}

// Wrap a plain-text body in a minimal, readable HTML shell. Keeps template
// editing plain-text while emails still render cleanly.
export function bodyToHtml(body: string, companyName: string): string {
  const escaped = body
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const withBreaks = escaped.replace(/\n/g, "<br>");
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1e26;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e7e9ee;border-radius:12px;padding:24px;">
    <div style="font-size:14px;line-height:1.6;">${withBreaks}</div>
    <div style="margin-top:20px;padding-top:16px;border-top:1px solid #eef0f3;font-size:12px;color:#8a8f9c;">${companyName}</div>
  </div>
</body></html>`;
}
