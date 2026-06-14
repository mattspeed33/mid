import { CONFIG } from "./config.mjs";

// Thin client for the app's bearer-authed agent API.
//   GET  /api/agent/outbox?ownerId=…           → replies awaiting posting on FF
//   POST /api/agent/outbox/:leadId/posted      → confirm a reply was posted

const authHeaders = {
  Authorization: `Bearer ${CONFIG.agentSecret}`,
  "Content-Type": "application/json",
};

export async function fetchOutbox() {
  const url = `${CONFIG.appUrl}/api/agent/outbox?ownerId=${encodeURIComponent(
    CONFIG.ownerId,
  )}`;
  const res = await fetch(url, { headers: authHeaders });
  if (!res.ok) {
    throw new Error(`outbox ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return Array.isArray(data.items) ? data.items : [];
}

export async function markPosted(leadId) {
  const url = `${CONFIG.appUrl}/api/agent/outbox/${encodeURIComponent(
    leadId,
  )}/posted`;
  const res = await fetch(url, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ ownerId: CONFIG.ownerId }),
  });
  if (!res.ok) {
    throw new Error(`markPosted ${res.status}: ${await res.text()}`);
  }
}
