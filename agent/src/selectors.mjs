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

  // The reply text box within an open conversation thread.
  replyBox: [
    'textarea[name="message"]',
    'textarea[placeholder*="message" i]',
    'textarea[placeholder*="reply" i]',
    'div[contenteditable="true"]',
    "textarea",
  ],

  // The button that sends the reply.
  sendButton: [
    'button:has-text("Send")',
    'button:has-text("Reply")',
    'button[type="submit"]',
  ],
};
