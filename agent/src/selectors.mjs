// Furnished Finder DOM selectors — the ONLY FF-specific knowledge in the agent.
//
// FF has no API and no public/stable markup contract, so these must be confirmed
// against the live site (open FF, inspect, paste the real selectors). They're
// isolated here so confirming them is a 2-minute edit, not a code change.
//
// Each entry lists a few candidates; the helpers try them in order and use the
// first that matches. Prefer role/text-based locators (most resilient).

export const SELECTORS = {
  // A signal that we're logged OUT (login form visible / redirected to login).
  loggedOut: [
    'input[type="password"]',
    'input[name="Email"]',
    'text=/sign in/i',
  ],

  // A signal that we're logged IN and on the messages area.
  loggedIn: [
    'text=/messages/i',
    '[data-testid="inbox"]',
  ],

  // The reply text box at the bottom of an open conversation. FF uses the
  // placeholder "Type your message" (input or textarea, possibly contenteditable).
  replyBox: [
    '[placeholder="Type your message"]',
    'textarea[placeholder*="message" i]',
    'input[placeholder*="message" i]',
    'div[contenteditable="true"]',
    'textarea[name="message"]',
    "textarea",
  ],

  // The send control — FF renders it as a paper-plane ICON (no "Send" text), so
  // target it by role/aria. ff.mjs also falls back to pressing Enter in the box.
  sendButton: [
    'button[aria-label*="send" i]',
    '[role="button"][aria-label*="send" i]',
    'button[type="submit"]',
    'button:has-text("Send")',
  ],

  // --- READ LOOP (confirm against the live FF inbox; email backup covers inbound
  //     if these aren't dialed in yet) ---

  // Conversation rows in the left-hand Messages list.
  threadListItem: [
    '[data-testid="conversation"]',
    "a[href*='tenant-message?channel=']",
    "[class*='conversation']",
  ],
  // An unread marker on a conversation row (so we only open new ones).
  unreadThread: [
    "[class*='unread']",
    "[data-unread='true']",
    "span[class*='badge']",
  ],
  // Message bubbles inside an open thread.
  messageBubble: [
    "[class*='message']",
    "[class*='bubble']",
    "[data-message]",
  ],
  // Marks a bubble as FROM THE TRAVELER (vs. us). FF typically left-aligns the
  // other party; confirm the real class.
  inboundBubble: [
    "[class*='received']",
    "[class*='incoming']",
    "[class*='left']",
  ],
  // The traveler's name in the open conversation header.
  threadName: [
    "[data-testid='conversation-header'] h1",
    "header h1",
    "[class*='conversation'] [class*='name']",
    "h1",
  ],
  // The property title shown in the open conversation header
  // (e.g. "Hilltop Hideaway - Upstairs Condo").
  threadProperty: [
    "[class*='listing'] [class*='title']",
    "[class*='property'] [class*='title']",
    "[class*='listing-name']",
  ],
};
