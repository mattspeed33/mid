import "server-only";
import Browserbase from "@browserbasehq/sdk";

// Thin server-side client for the Connect-Furnished-Finder flow. A persistent
// Browserbase Context holds the landlord's FF login across sessions; the live view
// lets them sign in once (incl. 2FA). We store only the context id — never FF
// credentials. The central worker (worker/) reuses the same context to run the
// agent server-side.

export function browserbaseConfigured(): boolean {
  return (
    !!process.env.BROWSERBASE_API_KEY && !!process.env.BROWSERBASE_PROJECT_ID
  );
}

function client(): Browserbase {
  const apiKey = process.env.BROWSERBASE_API_KEY;
  if (!apiKey) throw new Error("BROWSERBASE_API_KEY not set");
  return new Browserbase({ apiKey });
}

function projectId(): string {
  const p = process.env.BROWSERBASE_PROJECT_ID;
  if (!p) throw new Error("BROWSERBASE_PROJECT_ID not set");
  return p;
}

// Create a fresh persistent context. Returns the context id to store on the owner.
export async function createContext(): Promise<string> {
  const ctx = await client().contexts.create({ projectId: projectId() });
  return ctx.id;
}

export interface LiveSession {
  sessionId: string;
  liveViewUrl: string; // embeddable, read/write — the user logs into FF here
}

// Start a keep-alive session on the owner's context and return its live view URL.
export async function createLiveSession(
  contextId: string,
): Promise<LiveSession> {
  const bb = client();
  const session = await bb.sessions.create({
    projectId: projectId(),
    browserSettings: { context: { id: contextId, persist: true } },
    keepAlive: true, // stay open while the user logs in
  });
  const debug = await bb.sessions.debug(session.id);
  return { sessionId: session.id, liveViewUrl: debug.debuggerFullscreenUrl };
}

// Release a session (the context's auth state persists for reuse).
export async function endSession(sessionId: string): Promise<void> {
  try {
    await client().sessions.update(sessionId, {
      projectId: projectId(),
      status: "REQUEST_RELEASE",
    });
  } catch (e) {
    console.warn(
      "endSession failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}
