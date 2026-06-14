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

// Enumerate the whole FF Messages inbox (recent first) and, for each conversation,
// extract the thread URL, traveler name, property, latest inbound message, and
// whether the traveler sent the last message. Best-effort: returns [] if the FF
// inbox DOM doesn't match SELECTORS. Capped at CONFIG.maxImport.
export async function readAllThreads(context) {
  const page = await context.newPage();
  const out = [];
  try {
    await page.goto(CONFIG.ffMessagesUrl, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);

    const urls = (await collectThreadUrls(page)).slice(0, CONFIG.maxImport);
    for (const url of urls) {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(800);
      out.push({
        externalId: url,
        guestName: await firstText(page, SELECTORS.threadName),
        propertyTitle: await firstText(page, SELECTORS.threadProperty),
        message: await latestInboundText(page),
        lastFromTenant: await isLastFromTenant(page),
      });
    }
  } catch (e) {
    console.warn("readAllThreads:", e instanceof Error ? e.message : e);
  } finally {
    await page.close();
  }
  return out;
}

// Conversation thread URLs from the Messages list (deduped, absolute).
async function collectThreadUrls(page) {
  let urls = [];
  for (const sel of SELECTORS.threadListItem) {
    const hrefs = await page
      .locator(sel)
      .evaluateAll((els) =>
        els
          .map((e) => e.getAttribute("href") || e.querySelector("a")?.getAttribute("href") || "")
          .filter((h) => h.includes("tenant-message?channel=")),
      )
      .catch(() => []);
    if (hrefs.length) {
      urls = hrefs;
      break;
    }
  }
  const origin = new URL(CONFIG.ffMessagesUrl).origin;
  return [...new Set(urls)].map((h) => (h.startsWith("http") ? h : origin + h));
}

// textContent of the first matching selector candidate.
async function firstText(page, candidates) {
  for (const sel of candidates) {
    const txt = await page
      .locator(sel)
      .first()
      .textContent()
      .catch(() => null);
    if (txt && txt.trim()) return txt.trim();
  }
  return null;
}

// All non-empty texts for the first matching selector candidate.
async function allTexts(page, candidates) {
  for (const sel of candidates) {
    const texts = await page
      .locator(sel)
      .evaluateAll((els) => els.map((e) => e.textContent?.trim() || ""))
      .catch(() => []);
    const nonEmpty = texts.filter(Boolean);
    if (nonEmpty.length) return nonEmpty;
  }
  return [];
}

// The text of the most recent traveler (inbound) bubble in the open thread.
async function latestInboundText(page) {
  const inb = await allTexts(page, SELECTORS.inboundBubble);
  return inb.length ? inb[inb.length - 1] : null;
}

// Did the traveler send the last message? True if the last bubble overall is the
// last inbound bubble. Defaults to true when we can't tell.
async function isLastFromTenant(page) {
  const all = await allTexts(page, SELECTORS.messageBubble);
  const inb = await allTexts(page, SELECTORS.inboundBubble);
  if (!all.length || !inb.length) return true;
  return all[all.length - 1] === inb[inb.length - 1];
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
