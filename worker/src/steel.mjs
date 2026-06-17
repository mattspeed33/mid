import Steel from "steel-sdk";
import { CONFIG } from "./config.mjs";

// On-demand Steel sessions for posting FF replies. We replay the owner's captured
// auth state (cookies + localStorage) via `sessionContext` so the browser is
// already logged into FF — no per-run login. Capture fresh state after a run to
// keep the login from drifting.
const steel = new Steel({ steelAPIKey: CONFIG.steelApiKey });

export async function createSession(authContext) {
  const session = await steel.sessions.create(
    authContext ? { sessionContext: authContext } : {},
  );
  // Playwright connects over CDP; the API key rides as a query param.
  return {
    id: session.id,
    connectUrl: `${session.websocketUrl}&apiKey=${CONFIG.steelApiKey}`,
  };
}

// Capture a live session's auth (cookies + localStorage) BEFORE releasing it, so
// we can persist and replay it next time.
export async function captureContext(sessionId) {
  return steel.sessions.context(sessionId);
}

export async function endSession(sessionId) {
  if (!sessionId) return;
  try {
    await steel.sessions.release(sessionId);
  } catch {
    /* best-effort */
  }
}
