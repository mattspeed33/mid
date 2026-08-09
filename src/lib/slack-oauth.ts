import "server-only";
import crypto from "node:crypto";

// Minimal Slack OAuth v2 + request signing over fetch — no SDK, mirroring
// google-oauth.ts. Protocol only: no database, no app types.

const AUTH_URL = "https://slack.com/oauth/v2/authorize";
const ACCESS_URL = "https://slack.com/api/oauth.v2.access";

// chat:write posts to channels the bot is in; chat:write.public lets it post to
// any public channel without being invited first. incoming-webhook is the one
// that earns its place: it makes Slack render a channel picker inside the
// consent screen, so the operator chooses the destination during install and we
// need no channel-picker UI of our own. We keep the channel id it returns but
// post with chat.postMessage, because only that returns the message `ts` we need
// later to rewrite a card in place.
export const SLACK_SCOPES = ["chat:write", "chat:write.public", "incoming-webhook"];

export function slackConfigured(): boolean {
  return (
    !!process.env.SLACK_CLIENT_ID &&
    !!process.env.SLACK_CLIENT_SECRET &&
    !!process.env.SLACK_SIGNING_SECRET
  );
}

function clientId(): string {
  return process.env.SLACK_CLIENT_ID ?? "";
}
function clientSecret(): string {
  return process.env.SLACK_CLIENT_SECRET ?? "";
}

export function buildInstallUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId(),
    scope: SLACK_SCOPES.join(","),
    redirect_uri: redirectUri,
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export interface SlackInstall {
  botToken: string;
  botUserId: string | null;
  appId: string | null;
  teamId: string;
  teamName: string | null;
  authedUserId: string | null;
  channelId: string | null;
  channelName: string | null;
  scopes: string | null;
}

interface AccessResponse {
  ok: boolean;
  error?: string;
  access_token?: string;
  bot_user_id?: string;
  app_id?: string;
  scope?: string;
  team?: { id?: string; name?: string };
  authed_user?: { id?: string };
  incoming_webhook?: { channel?: string; channel_id?: string };
}

export async function exchangeCode(
  code: string,
  redirectUri: string,
): Promise<SlackInstall> {
  const body = new URLSearchParams({
    code,
    client_id: clientId(),
    client_secret: clientSecret(),
    redirect_uri: redirectUri,
  });
  const r = await fetch(ACCESS_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  // Slack answers 200 with { ok: false, error } on failure, so r.ok proves
  // nothing. This is the single most common way to get Slack auth wrong.
  const j = (await r.json()) as AccessResponse;
  if (!j.ok || !j.access_token || !j.team?.id) {
    throw new Error(`Slack token exchange failed: ${j.error ?? "unknown error"}`);
  }
  return {
    botToken: j.access_token,
    botUserId: j.bot_user_id ?? null,
    appId: j.app_id ?? null,
    teamId: j.team.id,
    teamName: j.team.name ?? null,
    authedUserId: j.authed_user?.id ?? null,
    channelId: j.incoming_webhook?.channel_id ?? null,
    // Slack returns the channel *name* here (e.g. "#ops"); strip the leading #.
    channelName: j.incoming_webhook?.channel?.replace(/^#/, "") ?? null,
    scopes: j.scope ?? null,
  };
}

/* ---------- request signing ---------- */

const REPLAY_WINDOW_SECONDS = 300;

// Verify Slack's v0 signature over the RAW request body.
//
// Two things the caller must get right, both enforced by this signature: the
// body has to be the exact bytes Slack sent (read once with req.text(), never
// req.formData(), which consumes the stream unrecoverably), and the timestamp
// check runs before the HMAC so a flood of garbage can't spend CPU on hashing.
//
// Fails closed when SLACK_SIGNING_SECRET is unset, matching cronAuthorized.
export function verifySlackSignature(input: {
  signature: string | null;
  timestamp: string | null;
  rawBody: string;
}): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret) return false;
  const { signature, timestamp, rawBody } = input;
  if (!signature || !timestamp) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > REPLAY_WINDOW_SECONDS) return false;

  const expected =
    "v0=" +
    crypto
      .createHmac("sha256", secret)
      .update(`v0:${timestamp}:${rawBody}`)
      .digest("hex");
  return safeEqual(expected, signature);
}

// Constant-time compare that tolerates length mismatch without throwing —
// same shape as the helper in agent-auth.ts.
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}
