import "server-only";

// Kick the event-driven Furnished Finder worker to post any queued replies for this
// owner. The worker returns 202 immediately and opens a Browserbase session only if
// the outbox is non-empty, so awaiting this is cheap. Fail-soft: a missing config or
// a worker hiccup must never break the action that queued the reply (the reply stays
// queued and will post on the next trigger / manual drain).
export async function triggerFfPost(ownerId: string): Promise<void> {
  const url = process.env.FF_WORKER_URL;
  const secret = process.env.AGENT_SECRET;
  if (!url || !secret) return;
  try {
    await fetch(`${url.replace(/\/$/, "")}/run`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ownerId }),
    });
  } catch (e) {
    console.warn("triggerFfPost failed:", e instanceof Error ? e.message : e);
  }
}
