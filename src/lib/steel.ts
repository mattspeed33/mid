import "server-only";
import Steel from "steel-sdk";

// Server-side Steel client for the Connect-Furnished-Finder flow. Steel replaces
// Browserbase: instead of a persistent context id, we capture the post-login
// auth state (cookies + localStorage) via sessions.context() and replay it into
// future sessions via the `sessionContext` param. We store only that auth blob —
// never FF credentials. The worker reuses the same blob to post replies.

export function steelConfigured(): boolean {
  return !!process.env.STEEL_API_KEY;
}

function client(): Steel {
  const key = process.env.STEEL_API_KEY;
  if (!key) throw new Error("STEEL_API_KEY not set");
  return new Steel({ steelAPIKey: key });
}

export interface LoginSession {
  sessionId: string;
  liveViewUrl: string; // interactive Steel live view — the user logs into FF here (incl. 2FA)
}

// Where to drop the user for login. FF redirects this to its sign-in page when the
// session isn't authenticated, and lands on the inbox once they are.
const FF_START_URL = "https://www.furnishedfinder.com/members/tenant-message";

// Start a session (replaying prior auth if we have it), best-effort navigate it to
// Furnished Finder, and return the embeddable INTERACTIVE live view. We use
// `debugUrl` (public, tokenized, with click/type + a nav bar) — NOT
// `sessionViewerUrl`, which is the Steel dashboard page and requires a Steel login.
export async function createLoginSession(
  authContext?: unknown,
): Promise<LoginSession> {
  const body: Steel.SessionCreateParams = {
    timeout: 900_000, // 15 min — enough to log in (incl. 2FA)
    ...(authContext
      ? {
          sessionContext:
            authContext as Steel.SessionCreateParams["sessionContext"],
        }
      : {}),
  };
  const session = await client().sessions.create(body);

  // Best-effort: drive the fresh browser to FF so the user lands on the login page.
  // Never fatal — if it fails, the interactive view still has a nav bar to type it.
  await Promise.race([
    navigateTo(session.websocketUrl, FF_START_URL),
    new Promise((resolve) => setTimeout(resolve, 20_000)),
  ]).catch((e) =>
    console.warn("login pre-navigate skipped:", e instanceof Error ? e.message : e),
  );

  const sep = session.debugUrl.includes("?") ? "&" : "?";
  return {
    sessionId: session.id,
    liveViewUrl: `${session.debugUrl}${sep}interactive=true&showControls=true`,
  };
}

// One-shot CDP navigation of a Steel session (login flow only — not the hot path).
async function navigateTo(websocketUrl: string, url: string): Promise<void> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(
    `${websocketUrl}&apiKey=${process.env.STEEL_API_KEY}`,
  );
  try {
    const ctx = browser.contexts()[0] ?? (await browser.newContext());
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 });
  } finally {
    // Close only the CDP connection — the Steel session stays alive for the user.
    await browser.close().catch(() => {});
  }
}

// Capture a live session's auth state (cookies + localStorage) to persist for
// reuse. Must be called BEFORE releasing the session.
export async function captureContext(sessionId: string): Promise<unknown> {
  return client().sessions.context(sessionId);
}

export async function releaseSession(sessionId: string): Promise<void> {
  try {
    await client().sessions.release(sessionId);
  } catch (e) {
    console.warn(
      "releaseSession failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}
