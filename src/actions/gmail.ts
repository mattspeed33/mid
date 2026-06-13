"use server";

import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/owner";
import { getGmailStatus, disconnectGmail, syncInbound } from "@/lib/gmail";
import { buildAuthUrl, googleOAuthConfigured } from "@/lib/google-oauth";

async function originFromHeaders(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const proto =
    host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

export async function gmailStatus(): Promise<{
  connected: boolean;
  email: string | null;
  configured: boolean;
}> {
  const owner = await currentOwner();
  const status = await getGmailStatus(owner);
  return { ...status, configured: googleOAuthConfigured() };
}

// Build the Google consent URL + stash a CSRF state cookie. The client redirects
// the browser to the returned URL.
export async function startGmailConnect(): Promise<{
  url?: string;
  error?: string;
}> {
  await currentOwner(); // must be signed in
  if (!googleOAuthConfigured())
    return { error: "Google sign-in isn't configured yet." };
  const redirectUri = `${await originFromHeaders()}/api/oauth/google/callback`;
  const state = crypto.randomBytes(16).toString("hex");
  const c = await cookies();
  c.set("g_oauth_state", state, {
    httpOnly: true,
    secure: redirectUri.startsWith("https"),
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  return { url: buildAuthUrl(redirectUri, state) };
}

export async function disconnectGmailAction(): Promise<void> {
  const owner = await currentOwner();
  await disconnectGmail(owner);
  revalidatePath("/settings");
}

// Fail-soft: pull new Gmail replies for the signed-in owner (called on inbox
// load). Never throws so the inbox always renders.
export async function syncGmailForCurrentOwner(): Promise<{ added: number }> {
  try {
    const owner = await currentOwner();
    return await syncInbound(owner);
  } catch (e) {
    console.warn(
      "syncGmailForCurrentOwner failed:",
      e instanceof Error ? e.message : String(e),
    );
    return { added: 0 };
  }
}
