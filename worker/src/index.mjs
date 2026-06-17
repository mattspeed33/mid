import http from "node:http";
import { chromium } from "playwright-core";
import { CONFIG } from "./config.mjs";
import {
  listConnectedOwners,
  getConnection,
  updateAuthContext,
  markSynced,
  markExpired,
  markError,
} from "./db.mjs";
import { createSession, captureContext, endSession } from "./steel.mjs";
import { checkLoggedIn, postReply } from "./ff-core.mjs";
import { fetchOutbox, markPosted, notifyExpired } from "./api.mjs";

// Event-driven, multi-tenant FF agent. There is NO polling loop: the app pings
// POST /run { ownerId } whenever it queues a reply, and we open ONE Browserbase
// session only if that owner's outbox is non-empty, post the queued replies, and
// close. Browser minutes are consumed only for the seconds it takes to post a real
// reply — zero when idle. (Inbox capture is fully email-driven now, so the browser
// no longer reads threads on the hot path.)

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

// Open a session and drain this owner's outbox. Short-circuits with no browser
// session when there's nothing to post (the core cost-saving rule).
async function drainOwner(ownerId) {
  let items;
  try {
    items = await fetchOutbox(ownerId);
  } catch (e) {
    log(`✗ ${ownerId}: outbox fetch failed: ${e instanceof Error ? e.message : e}`);
    return;
  }
  if (!items.length) {
    log(`· ${ownerId}: outbox empty — no session opened`);
    return;
  }

  const conn = await getConnection(ownerId).catch(() => null);
  if (!conn || !conn.auth_context || conn.status !== "connected") {
    log(`· ${ownerId}: not connected — ${items.length} queued reply(ies) held`);
    return;
  }

  let session = null;
  let browser = null;
  try {
    session = await createSession(conn.auth_context);
    browser = await chromium.connectOverCDP(session.connectUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());

    if (!(await checkLoggedIn(context))) {
      await markExpired(ownerId, "Furnished Finder session expired");
      await notifyExpired(ownerId);
      log(`· ${ownerId}: expired (needs reconnect — owner emailed)`);
      return;
    }

    let posted = 0;
    for (const item of items) {
      const r = await postReply(context, item);
      if (r.ok) {
        await markPosted(ownerId, item.messageId);
        posted++;
      } else {
        log(`  ✗ ${ownerId} reply ${item.messageId}: ${r.error}`);
      }
    }
    // Refresh the stored auth (cookies may rotate) — capture BEFORE releasing.
    try {
      const fresh = await captureContext(session.id);
      if (fresh) await updateAuthContext(ownerId, fresh);
    } catch (e) {
      log(`  · ${ownerId}: context refresh skipped: ${e instanceof Error ? e.message : e}`);
    }
    await markSynced(ownerId);
    log(`· ${ownerId}: posted ${posted}/${items.length}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await markError(ownerId, msg).catch(() => {});
    log(`✗ ${ownerId}: ${msg}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (session) await endSession(session.id);
  }
}

// Per-owner single-flight + coalesce. FF allows one session per persistent context,
// so two near-simultaneous emails must not open two sessions; a request that arrives
// mid-run sets `rerun` so we drain once more for replies queued during the run.
const runState = new Map(); // ownerId -> { running, rerun }

function schedule(ownerId) {
  const s = runState.get(ownerId) ?? { running: false, rerun: false };
  if (s.running) {
    s.rerun = true;
    runState.set(ownerId, s);
    return;
  }
  s.running = true;
  s.rerun = false;
  runState.set(ownerId, s);
  (async () => {
    try {
      do {
        runState.get(ownerId).rerun = false;
        await drainOwner(ownerId);
      } while (runState.get(ownerId)?.rerun);
    } finally {
      const cur = runState.get(ownerId);
      if (cur) cur.running = false;
    }
  })();
}

/* ---------- HTTP server (Railway web service) ---------- */

function authorized(req) {
  return req.headers["authorization"] === `Bearer ${CONFIG.agentSecret}`;
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on("end", () => resolve(body));
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }
  if (req.method === "POST" && (req.url === "/run" || req.url?.startsWith("/run?"))) {
    if (!authorized(req)) {
      res.writeHead(401);
      res.end("unauthorized");
      return;
    }
    const raw = await readBody(req);
    let ownerId = null;
    try {
      ownerId = JSON.parse(raw || "{}").ownerId ?? null;
    } catch {
      /* ignore */
    }
    if (!ownerId) {
      res.writeHead(400);
      res.end("ownerId required");
      return;
    }
    // Accept immediately; the browser job runs async so the caller never waits.
    res.writeHead(202);
    res.end("accepted");
    schedule(ownerId);
    return;
  }
  res.writeHead(404);
  res.end("not found");
});

// `--once` = drain every connected owner a single time (manual recovery / CLI).
if (process.argv.includes("--once")) {
  const owners = await listConnectedOwners();
  log(`drain-all: ${owners.length} connected owner(s)`);
  for (const o of owners) await drainOwner(o.owner_id);
  process.exit(0);
} else {
  const port = Number(process.env.PORT || 8080);
  server.listen(port, () => log(`FF worker (event-driven) listening on :${port}`));
}
