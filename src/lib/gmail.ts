import "server-only";
import { supabase } from "@/lib/supabase";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  exchangeCode,
  fetchUserEmail,
  refreshAccessToken,
} from "@/lib/google-oauth";

// Gmail mailbox connection per owner (Tier 1). When an owner has a connection,
// their mail sends from their real Gmail address via the Gmail API.

export interface GmailConnection {
  owner_id: string;
  email: string;
  access_token: string | null;
  refresh_token: string; // decrypted in-memory
  expiry: string | null;
  scopes: string | null;
  history_id: string | null;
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
  return {
    ...(data as GmailConnection),
    refresh_token: decryptSecret((data as GmailConnection).refresh_token),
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
    // No refresh token (e.g. re-consent without prompt) — can't persist offline.
    throw new Error(
      "Google did not return a refresh token. Disconnect any prior grant and try again.",
    );
  }
  const email = await fetchUserEmail(tok.access_token);
  if (!email) throw new Error("Could not read the Google account email.");
  const expiry = new Date(Date.now() + tok.expires_in * 1000).toISOString();
  // Seed history_id from the mailbox profile for incremental reply sync.
  let historyId: string | null = null;
  try {
    const r = await fetch(`${GMAIL_API}/profile`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    });
    if (r.ok) historyId = ((await r.json()) as { historyId?: string }).historyId ?? null;
  } catch {
    /* non-fatal */
  }
  const { error } = await supabase.from("gmail_connections").upsert(
    {
      owner_id: owner,
      email,
      access_token: tok.access_token,
      refresh_token: encryptSecret(tok.refresh_token),
      expiry,
      scopes: tok.scope ?? null,
      history_id: historyId,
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
    .update({ access_token: refreshed.access_token, expiry })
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

function buildMime(args: {
  from: string;
  to: string;
  subject: string;
  html: string;
}): string {
  return (
    [
      `From: ${args.from}`,
      `To: ${args.to}`,
      `Subject: ${args.subject}`,
      "MIME-Version: 1.0",
      'Content-Type: text/html; charset="UTF-8"',
    ].join("\r\n") +
    "\r\n\r\n" +
    args.html
  );
}

export interface GmailSendResult {
  id: string | null;
  threadId: string | null;
  error: string | null;
}

// Send via the owner's Gmail. Passing gmailThreadId keeps the reply in the same
// Gmail conversation so the guest's replies thread naturally.
export async function sendGmail(
  owner: string,
  args: {
    to: string;
    subject: string;
    html: string;
    fromName: string;
    gmailThreadId?: string | null;
  },
): Promise<GmailSendResult> {
  try {
    const conn = await getConnection(owner);
    if (!conn) return { id: null, threadId: null, error: "No Gmail connection." };
    const accessToken = await getAccessToken(conn);
    const from = `${args.fromName} <${conn.email}>`;
    const raw = b64url(buildMime({ from, to: args.to, subject: args.subject, html: args.html }));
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
