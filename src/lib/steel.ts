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
  liveViewUrl: string; // interactive Steel viewer — the user logs into FF here (incl. 2FA)
}

// Start a session (replaying prior auth if we have it) and return its interactive
// viewer URL for the embedded login.
export async function createLoginSession(
  authContext?: unknown,
): Promise<LoginSession> {
  const body: Steel.SessionCreateParams = authContext
    ? {
        sessionContext:
          authContext as Steel.SessionCreateParams["sessionContext"],
      }
    : {};
  const session = await client().sessions.create(body);
  return { sessionId: session.id, liveViewUrl: session.sessionViewerUrl };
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
