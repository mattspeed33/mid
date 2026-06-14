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
};
