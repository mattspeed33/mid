import { CONFIG } from "./config.mjs";

// The worker calls the app's bearer-authed agent API per owner — same contract the
// local agent uses, just multi-tenant.
const headers = {
  Authorization: `Bearer ${CONFIG.agentSecret}`,
  "Content-Type": "application/json",
};

export async function postImport(ownerId, threads) {
  const res = await fetch(`${CONFIG.appUrl}/api/agent/import`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ownerId, threads }),
  });
  if (!res.ok) throw new Error(`import ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function fetchOutbox(ownerId) {
  const res = await fetch(
    `${CONFIG.appUrl}/api/agent/outbox?ownerId=${encodeURIComponent(ownerId)}`,
    { headers },
  );
  if (!res.ok) throw new Error(`outbox ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return Array.isArray(data.items) ? data.items : [];
}

export async function markPosted(ownerId, messageId) {
  const res = await fetch(
    `${CONFIG.appUrl}/api/agent/outbox/${encodeURIComponent(messageId)}/posted`,
    { method: "POST", headers, body: JSON.stringify({ ownerId }) },
  );
  if (!res.ok) throw new Error(`markPosted ${res.status}: ${await res.text()}`);
}

// Ask the app to email the owner that their FF session expired (best-effort).
export async function notifyExpired(ownerId) {
  try {
    await fetch(`${CONFIG.appUrl}/api/agent/notify-expired`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ownerId }),
    });
  } catch {
    /* best-effort */
  }
}
