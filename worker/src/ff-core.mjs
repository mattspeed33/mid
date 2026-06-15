import { join } from "node:path";
import { CONFIG } from "./config.mjs";

// FF interactions over a Playwright context (here: a Browserbase session attached
// via CDP). Reading the inbox uses FF's Stream Chat API response — no fragile DOM.
// Posting + the login check use the confirmed thread-page selectors.

const SELECTORS = {
  loggedOut: ['input[type="password"]', 'input[name="Email"]', "text=/sign in/i"],
  replyBox: [
    '[placeholder="Type your message"]',
    'textarea[placeholder*="message" i]',
    'input[placeholder*="message" i]',
    'div[contenteditable="true"]',
    "textarea",
  ],
  sendButton: [
    'button[aria-label*="send" i]',
    '[role="button"][aria-label*="send" i]',
    'button[type="submit"]',
    'button:has-text("Send")',
  ],
};

async function firstVisible(page, candidates, timeout = 4000) {
  for (const sel of candidates) {
    const loc = page.locator(sel).first();
    try {
      await loc.waitFor({ state: "visible", timeout });
      return loc;
    } catch {
      /* next */
    }
  }
  return null;
}

// Is this context still logged into FF? Loads the messages page and checks we
// weren't bounced to login.
export async function checkLoggedIn(context) {
  const page = await context.newPage();
  try {
    await page.goto(CONFIG.ffMessagesUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (/login|signin/i.test(page.url())) return false;
    const out = await firstVisible(page, SELECTORS.loggedOut, 2500);
    return !out;
  } catch {
    return false;
  } finally {
    await page.close();
  }
}

// Read the whole inbox by capturing the Stream Chat queryChannels response.
export async function readAllThreads(context) {
  const page = await context.newPage();
  let captured = null;
  let hostId = null;
  page.on("response", async (res) => {
    const url = res.url();
    if (!/chat\.stream-io-api\.com\/channels\?/.test(url)) return;
    try {
      const json = await res.json();
      if (json && Array.isArray(json.channels)) {
        captured = json;
        const m = /user_id=([^&]+)/.exec(url);
        hostId = m ? decodeURIComponent(m[1]) : null;
      }
    } catch {
      /* ignore */
    }
  });
  try {
    await page
      .goto(CONFIG.ffMessagesUrl, { waitUntil: "networkidle", timeout: 30000 })
      .catch(() => {});
    for (let i = 0; i < 20 && !captured; i++) await page.waitForTimeout(500);
  } finally {
    await page.close();
  }
  if (!captured) return [];
  return parseStreamChannels(captured, hostId).slice(0, CONFIG.maxImport);
}

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

function parseStreamChannels(json, hostId) {
  const origin = new URL(CONFIG.ffMessagesUrl).origin;
  const now = Date.now();
  return (json.channels || [])
    .map((entry) => {
      const c = entry.channel || {};
      const msgs = Array.isArray(entry.messages) ? entry.messages : [];
      const last = msgs[msgs.length - 1] || null;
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
    })
    .filter((r) => r.externalId.split("channel=")[1])
    .filter((r) => !r.lastMessageAt || now - Date.parse(r.lastMessageAt) <= NINETY_DAYS_MS)
    .sort(
      (a, b) =>
        (b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0) -
        (a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0),
    );
}

// Post one reply into a thread. item = { messageId, externalId, guestName, body }.
export async function postReply(context, item) {
  if (!item.externalId) return { ok: false, error: "no thread URL" };
  const page = await context.newPage();
  try {
    await page.goto(item.externalId, { waitUntil: "domcontentloaded", timeout: 30000 });
    const box = await firstVisible(page, SELECTORS.replyBox, 8000);
    if (!box) throw new Error("reply box not found");
    await box.click();
    await box.fill(item.body);
    const send = await firstVisible(page, SELECTORS.sendButton, 2500);
    if (send) await send.click();
    else await box.press("Enter");
    await page.waitForTimeout(1500);
    return { ok: true };
  } catch (e) {
    let shot = null;
    try {
      shot = join(process.cwd(), `error-${item.messageId || "x"}.png`);
      await page.screenshot({ path: shot, fullPage: true });
    } catch {
      /* ignore */
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e), screenshot: shot };
  } finally {
    await page.close();
  }
}
