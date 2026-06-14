import { CONFIG } from "./config.mjs";
import { fetchOutbox, markPosted, postInbound } from "./api.mjs";
import {
  openBrowser,
  ensureLoggedIn,
  postReply,
  readNewInbound,
} from "./ff.mjs";

// The FF conversation agent. Each pass:
//   1) read the inbox → report new tenant messages to the app (the AI replies),
//   2) drain the outbox → post the AI's queued replies into their FF threads.
// Capture of brand-new inquiries is handled by the app (email-forward + AI
// extract); this service is the live two-way transport for ongoing threads.

const ONCE = process.argv.includes("--once");
const seen = new Set(); // in-memory dedup of inbound this run

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

async function readPass(context) {
  const inbound = await readNewInbound(context, seen);
  if (inbound.length === 0) {
    log("inbox: nothing new");
    return;
  }
  for (const msg of inbound) {
    try {
      const matched = await postInbound(msg.externalId, msg.body);
      log(matched ? "✓ inbound → AI" : "· inbound (no matching lead yet)");
    } catch (e) {
      log("✗ inbound:", e instanceof Error ? e.message : e);
    }
  }
}

async function postPass(context) {
  const items = await fetchOutbox();
  if (items.length === 0) {
    log("outbox empty");
    return;
  }
  log(`outbox: ${items.length} to post`);
  for (const item of items) {
    const who = item.guestName || item.leadId;
    const res = await postReply(context, item);
    if (res.ok) {
      await markPosted(item.messageId);
      log(`✓ posted reply to ${who}`);
    } else {
      log(`✗ ${who}: ${res.error}${res.screenshot ? ` (see ${res.screenshot})` : ""}`);
    }
  }
}

const { browser, context } = await openBrowser();
try {
  await ensureLoggedIn(context);
  log(`logged in; app=${CONFIG.appUrl} owner=${CONFIG.ownerId}`);

  async function pass() {
    await readPass(context);
    await postPass(context);
  }

  if (ONCE) {
    await pass();
  } else {
    log(`polling every ${CONFIG.pollMs}ms (Ctrl-C to stop)`);
    for (;;) {
      try {
        await pass();
      } catch (e) {
        log("pass failed:", e instanceof Error ? e.message : e);
      }
      await new Promise((r) => setTimeout(r, CONFIG.pollMs));
    }
  }
} finally {
  await browser.close();
}
