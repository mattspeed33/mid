import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { currentOwner } from "@/lib/owner";
import { saveConnectionFromCode } from "@/lib/slack";

export const dynamic = "force-dynamic";

// Slack OAuth callback. Public in proxy.ts so Slack's redirect reaches it; the
// operator's Clerk session cookie rides along on the top-level GET, so
// currentOwner() still resolves the owner to attach the workspace to. State is
// validated against a cookie (CSRF). Mirrors the Google callback exactly.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  // Slack reports a declined install as ?error=access_denied rather than omitting
  // the code, so surface that as an error rather than a silent no-op.
  const denied = url.searchParams.get("error");

  const c = await cookies();
  const expected = c.get("slack_oauth_state")?.value;
  const rawReturn = c.get("slack_oauth_return")?.value;
  // Only trust a same-origin relative path — never redirect off-site.
  const returnTo =
    rawReturn && rawReturn.startsWith("/") && !rawReturn.startsWith("//")
      ? rawReturn
      : "/settings";
  const dest = new URL(returnTo, url.origin);

  function done(status: "connected" | "error") {
    dest.searchParams.set("slack", status);
    const res = NextResponse.redirect(dest);
    res.cookies.delete("slack_oauth_state");
    res.cookies.delete("slack_oauth_return");
    return res;
  }

  if (denied || !code || !state || !expected || state !== expected) {
    return done("error");
  }

  try {
    const owner = await currentOwner();
    const redirectUri = `${url.origin}/api/oauth/slack/callback`;
    await saveConnectionFromCode(owner, code, redirectUri);
    return done("connected");
  } catch (e) {
    console.warn(
      "[oauth/slack] connect failed:",
      e instanceof Error ? e.message : String(e),
    );
    return done("error");
  }
}
