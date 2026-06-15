import Browserbase from "@browserbasehq/sdk";
import { CONFIG } from "./config.mjs";

// Start/stop on-demand Browserbase sessions on an owner's persistent context. The
// context already holds their FF login (set up once via the app's live-view).
const bb = new Browserbase({ apiKey: CONFIG.browserbaseApiKey });

export async function createSession(contextId) {
  const session = await bb.sessions.create({
    projectId: CONFIG.browserbaseProjectId,
    browserSettings: { context: { id: contextId, persist: true } },
  });
  return { id: session.id, connectUrl: session.connectUrl };
}

export async function endSession(sessionId) {
  if (!sessionId) return;
  try {
    await bb.sessions.update(sessionId, {
      projectId: CONFIG.browserbaseProjectId,
      status: "REQUEST_RELEASE",
    });
  } catch {
    /* best-effort */
  }
}
