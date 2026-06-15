import { chromium } from "playwright-core";
import { CONFIG } from "./config.mjs";
import { listConnectedOwners, markSynced, markExpired, markError } from "./db.mjs";
import { createSession, endSession } from "./browserbase.mjs";
import { checkLoggedIn, readAllThreads, postReply } from "./ff-core.mjs";
import { postImport, fetchOutbox, markPosted, notifyExpired } from "./api.mjs";

// The always-on, multi-tenant FF agent. Every SYNC_INTERVAL it loops all connected
// owners; for each it attaches to their persistent Browserbase context (already
// logged into FF), imports their inbox (load-only), and posts the AI's queued
// replies. No per-user infra — one service runs the whole platform.

const ONCE = process.argv.includes("--once");

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

async function processOwner(conn) {
  const owner = conn.owner_id;
  let session = null;
  let browser = null;
  try {
    session = await createSession(conn.context_id);
    browser = await chromium.connectOverCDP(session.connectUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());

    if (!(await checkLoggedIn(context))) {
      await markExpired(owner, "Furnished Finder session expired");
      await notifyExpired(owner); // one-shot: owner was 'connected' until now
      log(`· ${owner}: expired (needs reconnect — owner emailed)`);
      return;
    }

    const threads = await readAllThreads(context);
    if (threads.length) {
      const sum = await postImport(owner, threads);
      log(`· ${owner}: imported ${threads.length} (new ${sum.created}, upd ${sum.updated})`);
    }

    const items = await fetchOutbox(owner);
    for (const item of items) {
      const r = await postReply(context, item);
      if (r.ok) await markPosted(owner, item.messageId);
      else log(`  ✗ ${owner} reply ${item.messageId}: ${r.error}`);
    }
    if (items.length) log(`· ${owner}: posted ${items.length} repl${items.length === 1 ? "y" : "ies"}`);

    await markSynced(owner);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await markError(owner, msg).catch(() => {});
    log(`✗ ${owner}: ${msg}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (session) await endSession(session.id);
  }
}

// Run a list through a worker pool of size `n`.
async function pool(items, n, fn) {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(runners);
}

async function pass() {
  const owners = await listConnectedOwners();
  log(`pass: ${owners.length} connected owner(s)`);
  await pool(owners, CONFIG.concurrency, processOwner);
}

if (ONCE) {
  await pass();
  process.exit(0);
} else {
  log(`worker up — every ${CONFIG.syncIntervalMs}ms, concurrency ${CONFIG.concurrency}`);
  for (;;) {
    try {
      await pass();
    } catch (e) {
      log("pass failed:", e instanceof Error ? e.message : e);
    }
    await new Promise((r) => setTimeout(r, CONFIG.syncIntervalMs));
  }
}
