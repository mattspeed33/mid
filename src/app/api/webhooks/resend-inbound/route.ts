import { NextResponse } from "next/server";
import { Webhook } from "svix";
import { appendInboundReply } from "@/actions/inbox";
import { fetchInboundText } from "@/lib/email";

export const dynamic = "force-dynamic";

// Resend inbound email webhook. Guest replies to a sent email arrive here
// (Resend signs the request via Svix). The reply-to we set on every outbound
// email is replies+<token>@<inbound_domain>, so the recipient carries the
// thread token — we match it and append a 'received' message.

interface InboundData {
  to?: unknown;
  recipient?: unknown;
  text?: unknown;
  html?: unknown;
  email_id?: unknown;
  id?: unknown;
  email?: { to?: unknown; text?: unknown; html?: unknown };
}

function extractToken(to: unknown): string | null {
  const arr = Array.isArray(to) ? to : [to];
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
    const m = /replies\+([a-z0-9]+)@/i.exec(s);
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
  const token = extractToken(to);
  console.log(
    "[resend-inbound] received; to=",
    JSON.stringify(to),
    "token=",
    token ? `${token.slice(0, 8)}…` : "none",
  );
  // Always 200 on unknown recipients so Resend doesn't retry / leak thread info.
  if (!token) return NextResponse.json({ ok: true, matched: false });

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
  const body = stripQuoted(String(raw)) || "(empty reply)";
  console.log("[resend-inbound] body length:", body.length, "emailId:", emailId ?? "none");

  const matched = await appendInboundReply(token, body);
  console.log(
    "[resend-inbound] appended:",
    matched ? "matched thread" : "NO thread for token",
  );
  return NextResponse.json({ ok: true, matched });
}
