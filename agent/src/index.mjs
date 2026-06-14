import { CONFIG } from "./config.mjs";
import { fetchOutbox, markPosted } from "./api.mjs";
import { openBrowser, ensureLoggedIn, postReply } from "./ff.mjs";

// The FF reply agent. Loop: pull approved replies from the app's outbox, post
// each into its FF thread, and confirm back. Capture is handled by the app
// (email-forward → AI extract); this service only closes the reply loop.

const ONCE = process.argv.includes("--once");

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

async function drainOnce(context) {
  const items = await fetchOutbox();
  if (items.length === 0) {
    log("outbox empty");
    return;
  }
  log(`outbox: ${items.length} repl${items.length === 1 ? "y" : "ies"} to post`);
  for (const item of items) {
    const who = item.guestName || item.leadId;
    const res = await postReply(context, item);
    if (res.ok) {
      await markPosted(item.leadId);
      log(`✓ posted reply to ${who}`);
    } else {
      log(`✗ ${who}: ${res.error}${res.screenshot ? ` (see ${res.screenshot})` : ""}`);
      // Leave it in the outbox; we'll retry on the next pass.
    }
  }
}

const { browser, context } = await openBrowser();
try {
  await ensureLoggedIn(context);
  log(`logged in; app=${CONFIG.appUrl} owner=${CONFIG.ownerId}`);

  if (ONCE) {
    await drainOnce(context);
  } else {
    log(`polling every ${CONFIG.pollMs}ms (Ctrl-C to stop)`);
    // Run immediately, then on an interval.
    for (;;) {
      try {
        await drainOnce(context);
      } catch (e) {
        log("pass failed:", e instanceof Error ? e.message : e);
      }
      await new Promise((r) => setTimeout(r, CONFIG.pollMs));
    }
  }
} finally {
  await browser.close();
}
