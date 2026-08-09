import "server-only";
import { supabase } from "@/lib/supabase";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { exchangeCode } from "@/lib/slack-oauth";

// The Slack workspace connection per owner, and the thin Web API calls we make.
// Mirrors gmail.ts: the token is decrypted in-memory only, and the status
// helper the UI consumes never sees it.
//
// Everything that talks to Slack here is FAIL-SOFT and time-boxed. These calls
// sit inside the Stripe webhook and the inbound-email ingest, and a Slack outage
// must never fail a payment record or lose a guest's message.

const API = "https://slack.com/api";
const TIMEOUT_MS = 3000;

export interface SlackConnection {
  owner_id: string;
  team_id: string;
  team_name: string | null;
  bot_token: string; // decrypted in-memory
  bot_user_id: string | null;
  channel_id: string;
  channel_name: string | null;
}

const SELECT = "owner_id, team_id, team_name, bot_token, bot_user_id, channel_id, channel_name";

function hydrate(row: Record<string, unknown> | null): SlackConnection | null {
  if (!row) return null;
  return {
    ...(row as unknown as SlackConnection),
    bot_token: decryptSecret(row.bot_token as string),
  };
}

export async function getConnection(owner: string): Promise<SlackConnection | null> {
  const { data } = await supabase
    .from("slack_connections")
    .select(SELECT)
    .eq("owner_id", owner)
    .maybeSingle();
  return hydrate(data as Record<string, unknown> | null);
}

// Inbound tenant resolution: a button click carries a Slack team, never an
// owner. The unique index on team_id makes this unambiguous.
export async function connectionForTeam(teamId: string): Promise<SlackConnection | null> {
  const { data } = await supabase
    .from("slack_connections")
    .select(SELECT)
    .eq("team_id", teamId)
    .maybeSingle();
  return hydrate(data as Record<string, unknown> | null);
}

// Lightweight status for the UI — never returns the token.
export async function getSlackStatus(owner: string): Promise<{
  connected: boolean;
  teamName: string | null;
  channelName: string | null;
}> {
  const { data } = await supabase
    .from("slack_connections")
    .select("team_name, channel_name")
    .eq("owner_id", owner)
    .maybeSingle();
  return {
    connected: !!data,
    teamName: (data?.team_name as string) ?? null,
    channelName: (data?.channel_name as string) ?? null,
  };
}

export async function isSlackConnected(owner: string): Promise<boolean> {
  const { data } = await supabase
    .from("slack_connections")
    .select("owner_id")
    .eq("owner_id", owner)
    .maybeSingle();
  return !!data;
}

// Persist a freshly-authorized install (called from the OAuth callback).
export async function saveConnectionFromCode(
  owner: string,
  code: string,
  redirectUri: string,
): Promise<{ teamName: string | null; channelName: string | null }> {
  const install = await exchangeCode(code, redirectUri);
  if (!install.channelId) {
    throw new Error(
      "Slack didn't return a channel. Pick a channel on the install screen and try again.",
    );
  }
  const { error } = await supabase.from("slack_connections").upsert(
    {
      owner_id: owner,
      team_id: install.teamId,
      team_name: install.teamName,
      bot_token: encryptSecret(install.botToken),
      bot_user_id: install.botUserId,
      app_id: install.appId,
      authed_user_id: install.authedUserId,
      channel_id: install.channelId,
      channel_name: install.channelName,
      scopes: install.scopes,
    },
    { onConflict: "owner_id" },
  );
  if (error) throw new Error(error.message);
  return { teamName: install.teamName, channelName: install.channelName };
}

export async function disconnectSlack(owner: string): Promise<void> {
  const conn = await getConnection(owner);
  if (conn) {
    // Best-effort revoke so the token dies on Slack's side too, not just ours.
    try {
      await call(conn.bot_token, "auth.revoke", {});
    } catch {
      /* revoking is courtesy; the row must go regardless */
    }
  }
  await supabase.from("slack_connections").delete().eq("owner_id", owner);
  await supabase.from("slack_messages").delete().eq("owner_id", owner);
}

/* ---------- Web API ---------- */

export interface SlackApiResult {
  ok: boolean;
  error?: string;
  channel?: string;
  ts?: string;
}

async function call(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<SlackApiResult> {
  const r = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=utf-8",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Slack signals failure in the body, not the status.
  return (await r.json()) as SlackApiResult;
}

export interface CardInput {
  blocks: unknown[];
  // Shown in the notification list and on mobile push. Slack renders a bare
  // "This content can't be displayed" without it.
  text: string;
}

// Post to the owner's configured channel. Returns null when the owner has no
// connection — every caller treats that as "nothing to do".
export async function postCard(
  owner: string,
  card: CardInput,
): Promise<SlackApiResult | null> {
  const conn = await getConnection(owner);
  if (!conn) return null;
  try {
    const res = await call(conn.bot_token, "chat.postMessage", {
      channel: conn.channel_id,
      text: card.text,
      blocks: card.blocks,
    });
    if (!res.ok) await handleApiError(owner, res.error);
    return res;
  } catch (e) {
    console.warn("slack postCard failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function updateCard(
  owner: string,
  target: { channel: string; ts: string },
  card: CardInput,
): Promise<SlackApiResult | null> {
  const conn = await getConnection(owner);
  if (!conn) return null;
  try {
    const res = await call(conn.bot_token, "chat.update", {
      channel: target.channel,
      ts: target.ts,
      text: card.text,
      blocks: card.blocks,
    });
    if (!res.ok) await handleApiError(owner, res.error);
    return res;
  } catch (e) {
    console.warn("slack updateCard failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

// A revoked or uninstalled app should stop claiming "Connected" in Settings.
async function handleApiError(owner: string, error?: string): Promise<void> {
  if (error === "token_revoked" || error === "account_inactive" || error === "invalid_auth") {
    console.warn(`slack: token no longer valid (${error}) — clearing connection`);
    await supabase.from("slack_connections").delete().eq("owner_id", owner);
    return;
  }
  console.warn("slack api error:", error);
}

// Reply privately to the person who pressed a button, without touching the
// shared card. response_url is the only way to reach just them.
export async function respondEphemeral(
  responseUrl: string,
  text: string,
): Promise<void> {
  try {
    await fetch(responseUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response_type: "ephemeral", replace_original: false, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    /* the operator still sees the card; a missing toast is not worth a throw */
  }
}

/* ---------- card ↔ record bookkeeping ---------- */

export async function rememberCard(
  owner: string,
  kind: string,
  recordId: string,
  channelId: string,
  messageTs: string,
): Promise<void> {
  const { error } = await supabase.from("slack_messages").upsert(
    { owner_id: owner, kind, record_id: recordId, channel_id: channelId, message_ts: messageTs },
    { onConflict: "owner_id,kind,record_id" },
  );
  if (error) console.warn("slack rememberCard failed:", error.message);
}

export async function findCard(
  owner: string,
  kind: string,
  recordId: string,
): Promise<{ channel: string; ts: string } | null> {
  const { data } = await supabase
    .from("slack_messages")
    .select("channel_id, message_ts")
    .eq("owner_id", owner)
    .eq("kind", kind)
    .eq("record_id", recordId)
    .maybeSingle();
  if (!data) return null;
  return { channel: data.channel_id as string, ts: data.message_ts as string };
}
