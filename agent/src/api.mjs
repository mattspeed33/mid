import { CONFIG } from "./config.mjs";

// Client for the app's bearer-authed agent API.
//   GET  /api/agent/outbox?ownerId=…            → outbound turns to post on FF
//   POST /api/agent/outbox/:messageId/posted    → confirm a turn was posted
//   POST /api/agent/messages                    → a tenant's new in-thread message

const authHeaders = {
  Authorization: `Bearer ${CONFIG.agentSecret}`,
  "Content-Type": "application/json",
};

export async function fetchOutbox() {
  const url = `${CONFIG.appUrl}/api/agent/outbox?ownerId=${encodeURIComponent(
    CONFIG.ownerId,
  )}`;
  const res = await fetch(url, { headers: authHeaders });
  if (!res.ok) throw new Error(`outbox ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return Array.isArray(data.items) ? data.items : [];
}

export async function markPosted(messageId) {
  const url = `${CONFIG.appUrl}/api/agent/outbox/${encodeURIComponent(
    messageId,
  )}/posted`;
  const res = await fetch(url, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ ownerId: CONFIG.ownerId }),
  });
  if (!res.ok) throw new Error(`markPosted ${res.status}: ${await res.text()}`);
}

// Report a tenant's new FF message. externalId is the thread URL (the app keys
// the lead by it). Returns whether it matched a known lead.
export async function postInbound(externalId, body) {
  const res = await fetch(`${CONFIG.appUrl}/api/agent/messages`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ ownerId: CONFIG.ownerId, externalId, body }),
  });
  if (!res.ok) throw new Error(`messages ${res.status}: ${await res.text()}`);
  return (await res.json())?.matched ?? false;
}

// Import scraped FF conversations into the pipeline (load-only). Returns the
// { created, updated, skipped } summary.
export async function postImport(threads) {
  const res = await fetch(`${CONFIG.appUrl}/api/agent/import`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ ownerId: CONFIG.ownerId, threads }),
  });
  if (!res.ok) throw new Error(`import ${res.status}: ${await res.text()}`);
  return await res.json();
}
