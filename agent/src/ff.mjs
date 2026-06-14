import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { CONFIG, STORAGE_STATE } from "./config.mjs";
import { SELECTORS } from "./selectors.mjs";

// Browser/session lifecycle + the two FF interactions the agent needs:
// confirm we're logged in, and post a reply into a thread.

// A realistic, non-automation browser fingerprint. Furnished Finder (like most
// sites) blocks logins from Playwright's default Chromium, so we use the real
// installed Chrome and hide the automation flags.
const REAL_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function launchHardened(headless) {
  const args = [
    "--disable-blink-features=AutomationControlled",
    "--no-default-browser-check",
  ];
  try {
    // Prefer the real Google Chrome binary (far less detectable than bundled).
    return await chromium.launch({ headless, channel: "chrome", args });
  } catch {
    console.warn(
      "  (real Chrome not found — falling back to bundled Chromium; FF may block login)",
    );
    return await chromium.launch({ headless, args });
  }
}

export async function newHardenedContext(browser, withState) {
  return browser.newContext({
    userAgent: REAL_UA,
    viewport: { width: 1280, height: 900 },
    ...(withState && existsSync(STORAGE_STATE)
      ? { storageState: STORAGE_STATE }
      : {}),
  });
}

export async function openBrowser() {
  if (!existsSync(STORAGE_STATE)) {
    throw new Error(
      "No saved login. Run `npm run login` once (headed) to sign in to Furnished Finder.",
    );
  }
  const browser = await launchHardened(CONFIG.headless);
  const context = await newHardenedContext(browser, true);
  return { browser, context };
}

// Try a list of selector candidates; return the first locator that's visible.
async function firstVisible(page, candidates, timeout = 4000) {
  for (const sel of candidates) {
    const loc = page.locator(sel).first();
    try {
      await loc.waitFor({ state: "visible", timeout });
      return loc;
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function ensureLoggedIn(context) {
  const page = await context.newPage();
  await page.goto(CONFIG.ffMessagesUrl, { waitUntil: "domcontentloaded" });
  const loggedOut = await firstVisible(page, SELECTORS.loggedOut, 2500);
  if (loggedOut || /login|signin/i.test(page.url())) {
    await page.close();
    throw new Error(
      "Furnished Finder session expired. Run `npm run login` again to refresh it.",
    );
  }
  await page.close();
}

// Read the whole FF inbox by capturing the Stream Chat `queryChannels` response
// the page fetches on load (FF messaging runs on chat.stream-io-api.com). Far more
// reliable than scraping React. Returns [{ externalId, guestName, propertyTitle,
// message, lastFromTenant }], recent-first, capped at CONFIG.maxImport, filtered to
// ~90 days.
export async function readAllThreads(context) {
  const page = await context.newPage();
  let captured = null;
  let hostId = null;

  page.on("response", async (res) => {
    const url = res.url();
    // The conversation list: POST .../channels?user_id=...  (not /users/block)
    if (!/chat\.stream-io-api\.com\/channels\?/.test(url)) return;
    try {
      const json = await res.json();
      if (json && Array.isArray(json.channels)) {
        captured = json;
        const m = /user_id=([^&]+)/.exec(url);
        hostId = m ? decodeURIComponent(m[1]) : null;
      }
    } catch {
      /* ignore non-JSON */
    }
  });

  try {
    await page
      .goto(CONFIG.ffMessagesUrl, { waitUntil: "networkidle", timeout: 30000 })
      .catch(() => {});
    for (let i = 0; i < 20 && !captured; i++) await page.waitForTimeout(500);
  } catch (e) {
    console.warn("readAllThreads:", e instanceof Error ? e.message : e);
  } finally {
    await page.close();
  }

  if (!captured) {
    console.warn("readAllThreads: no Stream channels response captured");
    return [];
  }
  return parseStreamChannels(captured, hostId).slice(0, CONFIG.maxImport);
}

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

function parseStreamChannels(json, hostId) {
  const origin = new URL(CONFIG.ffMessagesUrl).origin;
  const now = Date.now();
  const rows = (json.channels || []).map((entry) => {
    const c = entry.channel || {};
    const msgs = Array.isArray(entry.messages) ? entry.messages : [];
    const last = msgs[msgs.length - 1] || null;
    // Latest message from the traveler (anyone who isn't the logged-in host).
    let inbound = null;
    for (let i = msgs.length - 1; i >= 0; i--) {
      const uid = msgs[i]?.user?.id;
      if (uid && uid !== hostId) {
        inbound = msgs[i];
        break;
      }
    }
    return {
      externalId: `${origin}/members/tenant-message?channel=${c.id}`,
      guestName: c.created_by?.name || inbound?.user?.name || null,
      propertyTitle:
        c.name || c.listing_name || c.listing_title || c.property_name || null,
      message: inbound?.text || null,
      lastFromTenant: last ? last.user?.id !== hostId : true,
      lastMessageAt: c.last_message_at || null,
    };
  });
  // Recent-first, drop anything quiet for >90 days, and only real channels.
  return rows
    .filter((r) => r.externalId.includes("channel=") && r.externalId.split("channel=")[1])
    .filter((r) => !r.lastMessageAt || now - Date.parse(r.lastMessageAt) <= NINETY_DAYS_MS)
    .sort(
      (a, b) =>
        (b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0) -
        (a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0),
    );
}

// Post one reply. `item` = { messageId, leadId, externalId (thread URL), guestName, body }.
// Returns { ok } or { ok:false, error, screenshot }.
export async function postReply(context, item) {
  if (!item.externalId) {
    return {
      ok: false,
      error: "No thread URL (external_id) on this lead — can't locate the FF thread.",
    };
  }
  const page = await context.newPage();
  try {
    await page.goto(item.externalId, { waitUntil: "domcontentloaded" });

    const box = await firstVisible(page, SELECTORS.replyBox, 8000);
    if (!box) throw new Error("Reply box not found (confirm SELECTORS.replyBox).");
    await box.click();
    await box.fill(item.body);

    // FF's send is an icon button; if we can find it, click it — otherwise fall
    // back to pressing Enter inside the reply box (works for most chat inputs).
    const send = await firstVisible(page, SELECTORS.sendButton, 2500);
    if (send) {
      await send.click();
    } else {
      console.warn("  send button not matched — pressing Enter to send");
      await box.press("Enter");
    }

    // Give the network a moment to commit the send.
    await page.waitForTimeout(1500);
    return { ok: true };
  } catch (e) {
    let shot = null;
    try {
      shot = join(process.cwd(), `error-${item.leadId}.png`);
      await page.screenshot({ path: shot, fullPage: true });
    } catch {
      /* ignore screenshot failures */
    }
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      screenshot: shot,
    };
  } finally {
    await page.close();
  }
}
