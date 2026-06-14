import { CONFIG } from "./config.mjs";
import { fetchOutbox, markPosted, postImport } from "./api.mjs";
import { openBrowser, ensureLoggedIn, postReply, readAllThreads } from "./ff.mjs";

// The FF conversation agent. Each pass:
//   1) import — scrape the whole inbox → upsert every conversation as a pipeline
//      lead (load-only; the AI only replies to leads you've engaged), and feed new
//      tenant messages to already-engaged leads,
//   2) post — drain the outbox → post the AI's queued replies into their threads.

const ONCE = process.argv.includes("--once");

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

async function importPass(context) {
  const threads = await readAllThreads(context);
  if (threads.length === 0) {
    log("inbox: no conversations read (check selectors with HEADLESS=false)");
    return;
  }
  const sum = await postImport(threads);
  log(
    `import: read ${threads.length} threads → created ${sum.created}, updated ${sum.updated}, skipped ${sum.skipped}`,
  );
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
    await importPass(context);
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
