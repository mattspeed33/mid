import { chromium } from "playwright";
import { CONFIG, STORAGE_STATE } from "./config.mjs";
import { SELECTORS } from "./selectors.mjs";

// One-time (and occasional refresh) interactive login. Opens a real browser so
// you can sign in to Furnished Finder by hand — including 2FA — then saves the
// session to storageState.json for the headless agent to reuse.

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext();
const page = await context.newPage();

console.log("Opening Furnished Finder login…");
await page.goto(CONFIG.ffLoginUrl, { waitUntil: "domcontentloaded" });

console.log(
  "\n→ Log in in the browser window (complete any 2FA), and navigate until you can\n" +
    "  see your Messages. Then come back here and press ENTER.\n",
);

await new Promise((resolve) => {
  process.stdin.resume();
  process.stdin.once("data", () => resolve());
});

// Sanity check: make sure we actually look logged in before saving.
await page.goto(CONFIG.ffMessagesUrl, { waitUntil: "domcontentloaded" });
let ok = !/login|signin/i.test(page.url());
for (const sel of SELECTORS.loggedOut) {
  if (await page.locator(sel).first().isVisible().catch(() => false)) ok = false;
}

if (!ok) {
  console.warn(
    "⚠ Doesn't look logged in yet — saving anyway. If the agent fails, run login again.",
  );
}

await context.storageState({ path: STORAGE_STATE });
console.log(`✓ Saved session to ${STORAGE_STATE}`);

await browser.close();
process.exit(0);
