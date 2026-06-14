import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { CONFIG, STORAGE_STATE } from "./config.mjs";
import { SELECTORS } from "./selectors.mjs";

// Browser/session lifecycle + the two FF interactions the agent needs:
// confirm we're logged in, and post a reply into a thread.

export async function openBrowser() {
  const browser = await chromium.launch({ headless: CONFIG.headless });
  if (!existsSync(STORAGE_STATE)) {
    await browser.close();
    throw new Error(
      "No saved login. Run `npm run login` once (headed) to sign in to Furnished Finder.",
    );
  }
  const context = await browser.newContext({ storageState: STORAGE_STATE });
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

// Post one reply. `item` = { leadId, externalId (thread URL), guestName, body }.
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
