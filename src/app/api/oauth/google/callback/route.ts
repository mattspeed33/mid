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
  const settings = new URL("/settings", url.origin);

  const c = await cookies();
  const expected = c.get("g_oauth_state")?.value;

  if (!code || !state || !expected || state !== expected) {
    settings.searchParams.set("gmail", "error");
    const res = NextResponse.redirect(settings);
    res.cookies.delete("g_oauth_state");
    return res;
  }

  try {
    const owner = await currentOwner();
    const redirectUri = `${url.origin}/api/oauth/google/callback`;
    await saveConnectionFromCode(owner, code, redirectUri);
    settings.searchParams.set("gmail", "connected");
  } catch (e) {
    console.warn(
      "[oauth/google] connect failed:",
      e instanceof Error ? e.message : String(e),
    );
    settings.searchParams.set("gmail", "error");
  }

  const res = NextResponse.redirect(settings);
  res.cookies.delete("g_oauth_state");
  return res;
}
