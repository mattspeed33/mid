import { CONFIG } from "./config.mjs";
import { openBrowser, ensureLoggedIn } from "./ff.mjs";

// Diagnostic: open the FF Messages page and capture the JSON the React app fetches
// (the conversation list almost certainly comes from an API, not the DOM). Prints
// the JSON endpoints so we can read the inbox from the API instead of scraping.
// Run: npm run inspect   (uses your saved login)

const { browser, context } = await openBrowser();
await ensureLoggedIn(context);
const page = await context.newPage();

const hits = [];
page.on("response", async (res) => {
  const ct = res.headers()["content-type"] || "";
  if (!ct.includes("application/json")) return;
  let body = "";
  try {
    body = await res.text();
  } catch {
    /* ignore */
  }
  hits.push({ url: res.url(), status: res.status(), len: body.length, sample: body.slice(0, 600) });
});

console.log("loading messages page…");
await page.goto(CONFIG.ffMessagesUrl, { waitUntil: "networkidle" }).catch(() => {});
await page.waitForTimeout(3500);

console.log("\nfinal URL:", page.url());
console.log("channel anchors on page:", await page.locator("a[href*='channel=']").count());

const interesting = hits.filter((h) =>
  /conversation|message|inbox|thread|lead|channel|chat/i.test(h.url),
);
console.log(`\n=== LIKELY conversation-list endpoints (${interesting.length}) ===`);
for (const h of interesting) {
  console.log(`\n* ${h.status}  ${h.url}  (${h.len}b)`);
  console.log("  " + h.sample.replace(/\s+/g, " "));
}

console.log(`\n--- all ${hits.length} JSON responses (url only) ---`);
for (const h of hits) console.log(`${h.status}  ${h.url}`);

await browser.close();
process.exit(0);
