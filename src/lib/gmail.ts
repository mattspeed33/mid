import "server-only";
import { supabase } from "@/lib/supabase";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  exchangeCode,
  fetchUserEmail,
  refreshAccessToken,
} from "@/lib/google-oauth";

// Gmail mailbox connection per owner (Tier 1). Used ONLY to send from the
// owner's real address (scope: gmail.send — "sensitive", not "restricted", so
// no CASA). Replies are NOT read from Gmail; outbound mail carries a platform
// Reply-To (replies+<token>@<inbound_domain>) so guest replies route back
// through the Resend inbound webhook into the inbox — same path as Tier 0.

export interface GmailConnection {
  owner_id: string;
  email: string;
  access_token: string | null;
  refresh_token: string; // decrypted in-memory
  expiry: string | null;
  scopes: string | null;
}

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

export async function getConnection(
  owner: string,
): Promise<GmailConnection | null> {
  const { data } = await supabase
    .from("gmail_connections")
    .select("*")
    .eq("owner_id", owner)
    .maybeSingle();
  if (!data) return null;
  const row = data as GmailConnection;
  return {
    ...row,
    // Both tokens are encrypted at rest; decrypt in-memory for use. decryptSecret
    // passes legacy plaintext through unchanged, so pre-encryption rows still work.
    access_token: row.access_token ? decryptSecret(row.access_token) : null,
    refresh_token: decryptSecret(row.refresh_token),
  };
}

// Lightweight status for the UI — never returns tokens.
export async function getGmailStatus(
  owner: string,
): Promise<{ connected: boolean; email: string | null }> {
  const { data } = await supabase
    .from("gmail_connections")
    .select("email")
    .eq("owner_id", owner)
    .maybeSingle();
  return { connected: !!data, email: (data?.email as string) ?? null };
}

export async function isGmailConnected(owner: string): Promise<boolean> {
  const { data } = await supabase
    .from("gmail_connections")
    .select("owner_id")
    .eq("owner_id", owner)
    .maybeSingle();
  return !!data;
}

// Persist a freshly-authorized connection (called from the OAuth callback).
export async function saveConnectionFromCode(
  owner: string,
  code: string,
  redirectUri: string,
): Promise<{ email: string }> {
  const tok = await exchangeCode(code, redirectUri);
  if (!tok.refresh_token) {
    throw new Error(
      "Google did not return a refresh token. Disconnect any prior grant and try again.",
    );
  }
  const email = await fetchUserEmail(tok.access_token);
  if (!email) throw new Error("Could not read the Google account email.");
  const expiry = new Date(Date.now() + tok.expires_in * 1000).toISOString();
  const { error } = await supabase.from("gmail_connections").upsert(
    {
      owner_id: owner,
      email,
      access_token: encryptSecret(tok.access_token),
      refresh_token: encryptSecret(tok.refresh_token),
      expiry,
      scopes: tok.scope ?? null,
    },
    { onConflict: "owner_id" },
  );
  if (error) throw new Error(error.message);
  return { email };
}

export async function disconnectGmail(owner: string): Promise<void> {
  const conn = await getConnection(owner);
  if (conn?.refresh_token) {
    // Best-effort revoke at Google.
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(conn.refresh_token)}`,
        { method: "POST" },
      );
    } catch {
      /* ignore */
    }
  }
  await supabase.from("gmail_connections").delete().eq("owner_id", owner);
}

// Return a valid access token, refreshing (and persisting) if expired.
async function getAccessToken(conn: GmailConnection): Promise<string> {
  const stillValid =
    conn.access_token &&
    conn.expiry &&
    Date.parse(conn.expiry) - Date.now() > 60_000;
  if (stillValid) return conn.access_token as string;
  const refreshed = await refreshAccessToken(conn.refresh_token);
  const expiry = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
  await supabase
    .from("gmail_connections")
    .update({ access_token: encryptSecret(refreshed.access_token), expiry })
    .eq("owner_id", conn.owner_id);
  return refreshed.access_token;
}

function b64url(s: string): string {
  return Buffer.from(s, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

interface MimeAttachment {
  filename: string;
  content: string; // base64
  contentType?: string;
}

function wrap76(b64: string): string {
  return (b64.match(/.{1,76}/g) ?? []).join("\r\n");
}

// Strip CR and LF from a MIME header value to prevent header injection.
function hdr(value: string): string {
  return value.replace(/[\r\n]/g, "");
}

function buildMime(args: {
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string; // plain-text body; preferred when set (e.g. FF-thread replies)
  replyTo?: string;
  inReplyTo?: string; // the Message-ID we're replying to (threads the reply)
  references?: string; // References chain for threading
  attachments?: MimeAttachment[];
}): string {
  const head = [`From: ${hdr(args.from)}`, `To: ${hdr(args.to)}`, `Subject: ${hdr(args.subject)}`];
  if (args.replyTo) head.push(`Reply-To: ${hdr(args.replyTo)}`);
  if (args.inReplyTo) head.push(`In-Reply-To: ${hdr(args.inReplyTo)}`);
  if (args.references) head.push(`References: ${hdr(args.references)}`);
  head.push("MIME-Version: 1.0");

  if (!args.attachments?.length) {
    // Plain text when provided — Furnished Finder relays the email into its chat and
    // mangles HTML (hard-wraps at ~72 cols, strips styling); text posts verbatim.
    // Base64-encode it so the decoded body is byte-exact — otherwise Gmail applies
    // quoted-printable to the non-ASCII content and soft-wraps it at 76 cols, which
    // FF can re-render as ragged mid-sentence line breaks.
    if (args.text != null) {
      head.push('Content-Type: text/plain; charset="UTF-8"');
      head.push("Content-Transfer-Encoding: base64");
      return (
        head.join("\r\n") +
        "\r\n\r\n" +
        wrap76(Buffer.from(args.text, "utf8").toString("base64"))
      );
    }
    head.push('Content-Type: text/html; charset="UTF-8"');
    return head.join("\r\n") + "\r\n\r\n" + (args.html ?? "");
  }

  const boundary = `mn_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  head.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  const parts: string[] = [
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "",
    args.html ?? "",
  ];
  for (const a of args.attachments) {
    parts.push(
      `--${boundary}`,
      `Content-Type: ${a.contentType ?? "application/octet-stream"}; name="${a.filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${a.filename}"`,
      "",
      wrap76(a.content),
    );
  }
  parts.push(`--${boundary}--`, "");
  return head.join("\r\n") + "\r\n\r\n" + parts.join("\r\n");
}

export interface GmailSendResult {
  id: string | null;
  threadId: string | null;
  error: string | null;
}

// Send via the owner's Gmail. `replyTo` (the platform reply-token address) makes
// guest replies route back through the Resend inbound webhook. `gmailThreadId`
// keeps the owner's own Sent thread tidy.
export async function sendGmail(
  owner: string,
  args: {
    to: string;
    subject: string;
    html?: string;
    text?: string;
    fromName: string;
    replyTo?: string;
    inReplyTo?: string;
    references?: string;
    gmailThreadId?: string | null;
    attachments?: MimeAttachment[];
  },
): Promise<GmailSendResult> {
  try {
    const conn = await getConnection(owner);
    if (!conn) return { id: null, threadId: null, error: "No Gmail connection." };
    const accessToken = await getAccessToken(conn);
    const from = `${args.fromName} <${conn.email}>`;
    const raw = b64url(
      buildMime({
        from,
        to: args.to,
        subject: args.subject,
        html: args.html,
        text: args.text,
        replyTo: args.replyTo,
        inReplyTo: args.inReplyTo,
        references: args.references,
        attachments: args.attachments,
      }),
    );
    const body: Record<string, unknown> = { raw };
    if (args.gmailThreadId) body.threadId = args.gmailThreadId;
    const r = await fetch(`${GMAIL_API}/messages/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      return { id: null, threadId: null, error: `Gmail send failed: ${await r.text()}` };
    }
    const j = (await r.json()) as { id?: string; threadId?: string };
    return { id: j.id ?? null, threadId: j.threadId ?? null, error: null };
  } catch (e) {
    return {
      id: null,
      threadId: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/* ---------- read (gmail.readonly) ---------- */

export interface GmailMessage {
  id: string;
  threadId: string;
  messageId: string | null; // RFC 5322 Message-ID header (for In-Reply-To)
  from: string | null;
  replyTo: string | null;
  to: string | null;
  subject: string | null;
  date: string | null;
  references: string | null;
  body: string; // decoded text (prefers text/plain, falls back to html)
}

function b64urlDecode(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
    "utf8",
  );
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

// Walk the MIME tree collecting the best text we can: prefer text/plain, else html.
function extractBody(payload: GmailPart | undefined): string {
  if (!payload) return "";
  let plain = "";
  let html = "";
  const walk = (p: GmailPart) => {
    if (p.body?.data) {
      if (p.mimeType === "text/plain") plain += b64urlDecode(p.body.data);
      else if (p.mimeType === "text/html") html += b64urlDecode(p.body.data);
    }
    for (const child of p.parts ?? []) walk(child);
  };
  walk(payload);
  // Senders like Furnished Finder ship a sparse text/plain part ("view in browser")
  // next to the real HTML, so preferring plain unconditionally drops the content we
  // need to parse. Use plain only when it carries real text; otherwise fall back to HTML.
  if (plain.trim().length >= 200) return plain;
  return html || plain;
}

// List message ids matching a Gmail search query (e.g. "from:furnishedfinder.com
// newer_than:2d"), newest first.
export async function listMessages(
  owner: string,
  query: string,
  maxResults = 20,
): Promise<{ id: string; threadId: string }[]> {
  const conn = await getConnection(owner);
  if (!conn) return [];
  const accessToken = await getAccessToken(conn);
  const url = `${GMAIL_API}/messages?q=${encodeURIComponent(query)}&maxResults=${maxResults}`;
  const r = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!r.ok) {
    console.warn("listMessages failed:", await r.text());
    return [];
  }
  const j = (await r.json()) as {
    messages?: { id: string; threadId: string }[];
  };
  return j.messages ?? [];
}

// Fetch a full message: decoded body + the headers we need to reply in-thread.
export async function getMessage(
  owner: string,
  id: string,
): Promise<GmailMessage | null> {
  const conn = await getConnection(owner);
  if (!conn) return null;
  const accessToken = await getAccessToken(conn);
  const r = await fetch(`${GMAIL_API}/messages/${id}?format=full`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!r.ok) {
    console.warn("getMessage failed:", await r.text());
    return null;
  }
  const j = (await r.json()) as {
    id: string;
    threadId: string;
    payload?: GmailPart & { headers?: { name: string; value: string }[] };
  };
  const headers = j.payload?.headers ?? [];
  const h = (name: string) =>
    headers.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value ??
    null;
  return {
    id: j.id,
    threadId: j.threadId,
    messageId: h("Message-ID"),
    from: h("From"),
    replyTo: h("Reply-To"),
    to: h("To"),
    subject: h("Subject"),
    date: h("Date"),
    references: h("References"),
    body: extractBody(j.payload),
  };
}
