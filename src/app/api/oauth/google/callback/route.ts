import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { currentOwner } from "@/lib/owner";
import { saveConnectionFromCode } from "@/lib/gmail";

export const dynamic = "force-dynamic";

// Google OAuth callback for the Gmail mailbox connection (distinct from Clerk
// login). This route is public in proxy.ts so Google's redirect reaches it; the
// user's Clerk session cookie still rides along, so currentOwner() resolves the
// owner to attach the connection to. State is validated against a cookie (CSRF).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  const c = await cookies();
  const expected = c.get("g_oauth_state")?.value;
  // Return-path cookie set by startGmailConnect() when called with a returnTo
  // (e.g. the onboarding wizard); defaults to /settings for the existing flow.
  // Only trust a same-origin relative path — never redirect off-site.
  const rawReturn = c.get("g_oauth_return")?.value;
  const returnTo =
    rawReturn && rawReturn.startsWith("/") && !rawReturn.startsWith("//")
      ? rawReturn
      : "/settings";
  const dest = new URL(returnTo, url.origin);

  function done(status: "connected" | "error") {
    dest.searchParams.set("gmail", status);
    const res = NextResponse.redirect(dest);
    res.cookies.delete("g_oauth_state");
    res.cookies.delete("g_oauth_return");
    return res;
  }

  if (!code || !state || !expected || state !== expected) {
    return done("error");
  }

  try {
    const owner = await currentOwner();
    const redirectUri = `${url.origin}/api/oauth/google/callback`;
    await saveConnectionFromCode(owner, code, redirectUri);
    return done("connected");
  } catch (e) {
    console.warn(
      "[oauth/google] connect failed:",
      e instanceof Error ? e.message : String(e),
    );
    return done("error");
  }
}
