import "server-only";
import { Resend } from "resend";

// Thin Resend adapter. Sending is inert until RESEND_API_KEY is set (mirrors the
// categorize() fail-soft pattern), so the app runs fine before email is wired.

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

export interface SendArgs {
  to: string;
  subject: string;
  html: string;
  from: string; // "Name <addr@domain>"
  replyTo?: string;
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
    });
    if (error) return { id: null, error: error.message };
    return { id: data?.id ?? null, error: null };
  } catch (e) {
    return { id: null, error: e instanceof Error ? e.message : String(e) };
  }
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
