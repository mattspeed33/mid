"use server";

import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/owner";
import { getSlackStatus, disconnectSlack } from "@/lib/slack";
import { buildInstallUrl, slackConfigured } from "@/lib/slack-oauth";

// Connect / disconnect the Slack workspace. Byte-for-byte parallel to
// actions/gmail.ts — same state-cookie CSRF, same redirect-from-the-client shape.

async function originFromHeaders(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const proto =
    host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

export async function slackStatus(): Promise<{
  connected: boolean;
  teamName: string | null;
  channelName: string | null;
  configured: boolean;
}> {
  const owner = await currentOwner();
  const status = await getSlackStatus(owner);
  return { ...status, configured: slackConfigured() };
}

// Build the Slack consent URL + stash a CSRF state cookie. The client redirects
// the browser to the returned URL; Slack sends it back to our callback route.
export async function startSlackConnect(returnTo?: string): Promise<{
  url?: string;
  error?: string;
}> {
  await currentOwner(); // must be signed in
  if (!slackConfigured())
    return { error: "Slack isn't configured yet (needs the Slack app credentials)." };
  const redirectUri = `${await originFromHeaders()}/api/oauth/slack/callback`;
  const state = crypto.randomBytes(16).toString("hex");
  const secure = redirectUri.startsWith("https");
  const c = await cookies();
  c.set("slack_oauth_state", state, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  if (returnTo) {
    c.set("slack_oauth_return", returnTo, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      maxAge: 600,
      path: "/",
    });
  }
  return { url: buildInstallUrl(redirectUri, state) };
}

export async function disconnectSlackAction(): Promise<void> {
  const owner = await currentOwner();
  await disconnectSlack(owner);
  revalidatePath("/settings");
}
