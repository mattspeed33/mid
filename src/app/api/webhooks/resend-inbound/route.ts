import { NextResponse } from "next/server";
import { Webhook } from "svix";
import { appendInboundReply } from "@/actions/inbox";
import { ingestForwardedFfEmail } from "@/actions/leads";
import { ingestLeadReplyByToken } from "@/actions/conversation";
import { fetchInboundText } from "@/lib/email";

export const dynamic = "force-dynamic";

// Resend inbound email webhook. Guest replies to a sent email arrive here
// (Resend signs the request via Svix). The reply-to we set on every outbound
// email is replies+<token>@<inbound_domain>, so the recipient carries the
// thread token — we match it and append a 'received' message.

interface InboundData {
  to?: unknown;
  recipient?: unknown;
  subject?: unknown;
  text?: unknown;
  html?: unknown;
  email_id?: unknown;
  id?: unknown;
  email?: { to?: unknown; subject?: unknown; text?: unknown; html?: unknown };
}

// Pull the +tag token out of a recipient list for a given local-part prefix
// (replies → reply routing, leads → FF email-forward capture).
function extractTagToken(to: unknown, prefix: string): string | null {
  const arr = Array.isArray(to) ? to : [to];
  const re = new RegExp(`${prefix}\\+([a-z0-9]+)@`, "i");
  for (const item of arr) {
    const s =
      typeof item === "string"
        ? item
        : item && typeof item === "object"
          ? String(
              (item as Record<string, unknown>).address ??
                (item as Record<string, unknown>).email ??
                "",
            )
          : "";
    const m = re.exec(s);
    if (m) return m[1].toLowerCase();
  }
  return null;
}

// Trim the guest's new text from the quoted history below it.
function stripQuoted(text: string): string {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith(">")) break;
    if (/^On .+wrote:$/.test(t)) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(t)) break;
    if (/^_{5,}$/.test(t)) break;
    if (out.length && /^From:\s/.test(t)) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

// Health check: lets you curl the URL (with the Vercel bypass param) to confirm
// the endpoint is reachable past Deployment Protection before involving Resend.
export async function GET() {
  return NextResponse.json({
    ok: true,
    route: "resend-inbound",
    configured: !!process.env.RESEND_INBOUND_SECRET,
  });
}

export async function POST(req: Request) {
  const secret = process.env.RESEND_INBOUND_SECRET;
  if (!secret) {
    console.warn("[resend-inbound] RESEND_INBOUND_SECRET not set");
    return NextResponse.json({ error: "Inbound not configured" }, { status: 500 });
  }

  const payload = await req.text();
  const headers = {
    "svix-id": req.headers.get("svix-id") ?? "",
    "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
    "svix-signature": req.headers.get("svix-signature") ?? "",
  };

  let evt: { data?: InboundData } & InboundData;
  try {
    evt = new Webhook(secret).verify(payload, headers) as {
      data?: InboundData;
    } & InboundData;
  } catch (e) {
    console.warn(
      "[resend-inbound] signature verify failed:",
      e instanceof Error ? e.message : String(e),
    );
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const data: InboundData = (evt.data ?? evt) as InboundData;
  const to = data.to ?? data.recipient ?? data.email?.to;
  const replyToken = extractTagToken(to, "replies");
  const ingestToken = extractTagToken(to, "leads");
  const leadReplyToken = extractTagToken(to, "lr");
  console.log(
    "[resend-inbound] received; to=",
    JSON.stringify(to),
    "reply=",
    replyToken ? `${replyToken.slice(0, 8)}…` : "none",
    "ingest=",
    ingestToken ? `${ingestToken.slice(0, 8)}…` : "none",
  );
  // Always 200 on unknown recipients so Resend doesn't retry / leak thread info.
  if (!replyToken && !ingestToken && !leadReplyToken)
    return NextResponse.json({ ok: true, matched: false });

  // The email.received payload is metadata-only — fetch the body by id.
  const emailId =
    typeof data.email_id === "string"
      ? data.email_id
      : typeof data.id === "string"
        ? data.id
        : null;
  let raw =
    (typeof data.text === "string" && data.text) ||
    (typeof data.email?.text === "string" && data.email.text) ||
    "";
  if (!raw && emailId) raw = await fetchInboundText(emailId);
  if (!raw) {
    const html = data.html ?? data.email?.html;
    if (typeof html === "string") raw = html.replace(/<[^>]+>/g, " ");
  }

  // leads+<token>@ → a forwarded Furnished Finder notification: parse → new lead.
  // Prepend the subject ("Direct Message from <name> for <property>") — the
  // cleanest source of guest + property for the extractor.
  if (ingestToken) {
    const subject =
      (typeof data.subject === "string" && data.subject) ||
      (typeof data.email?.subject === "string" && data.email.subject) ||
      "";
    const withSubject = subject ? `Subject: ${subject}\n\n${raw}` : String(raw);
    const captured = await ingestForwardedFfEmail(ingestToken, withSubject);
    console.log("[resend-inbound] FF capture:", captured ? "lead created" : "no owner");
    return NextResponse.json({ ok: true, captured });
  }

  // lr+<token>@ → a direct-email lead (housing request) replied → into the pipeline.
  if (leadReplyToken) {
    const body = stripQuoted(String(raw)) || "(empty reply)";
    const matched = await ingestLeadReplyByToken(leadReplyToken, body);
    console.log("[resend-inbound] lead reply:", matched ? "matched lead" : "no lead");
    return NextResponse.json({ ok: true, matched });
  }

  // replies+<token>@ → a guest reply to a thread.
  const body = stripQuoted(String(raw)) || "(empty reply)";
  console.log("[resend-inbound] body length:", body.length, "emailId:", emailId ?? "none");
  const matched = await appendInboundReply(replyToken as string, body);
  console.log(
    "[resend-inbound] appended:",
    matched ? "matched thread" : "NO thread for token",
  );
  return NextResponse.json({ ok: true, matched });
}
