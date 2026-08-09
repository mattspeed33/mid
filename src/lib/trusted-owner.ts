import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Lets a session-less caller (today: the Slack interactivity webhook) act as an
// owner, WITHOUT making that ability reachable from a browser.
//
// The problem this exists to solve:
//
// Slack button presses arrive with no Clerk session, so currentOwner() throws.
// The obvious fix is to give the actions an optional ownerId parameter. That
// fix is a cross-tenant write hole, and this codebase already says why:
//
//   "every export of an action file is reachable by direct POST"
//        — src/lib/availability.ts
//   "the action is reachable by direct POST"
//        — src/actions/leads.ts
//
// approveBookingRequest is imported by a client component, so its action id is
// in the shipped browser bundle. Today currentOwner() is the only thing making
// a forged POST safe. A trusted-by-default ownerId parameter would let any
// signed-in tenant approve, price, lease and email a booking inside someone
// else's account — and `currentOwnerOrNull() ?? ownerId` is no better, because
// server actions dispatch against any route, including the public /portal and
// /intake ones, where a POST arrives with no session at all.
//
// So the trust lives in the CONTEXT, not in the argument. Only code that has
// already authenticated by some other means — the Slack route, after verifying
// Slack's request signature — opens the context. A browser POST never runs
// inside one, so the same forged ownerId throws instead of being honoured.
//
// AsyncLocalStorage is native (node:async_hooks) and is what Next itself uses
// for request context, so this adds no dependency and survives awaits.

interface TrustContext {
  owner: string;
  // What vouched for this owner, for error messages and future auditing.
  via: string;
}

const store = new AsyncLocalStorage<TrustContext>();

// Open a trusted context. `fn` and everything it awaits may pass this owner id
// to an action's ownerId parameter; nothing outside can.
export function runAsOwner<T>(
  owner: string,
  via: string,
  fn: () => Promise<T>,
): Promise<T> {
  return store.run({ owner, via }, fn);
}

// Validate a claimed owner id. Returns it when we're inside a trusted context
// that vouched for exactly this owner; throws otherwise.
//
// Callers use it as:  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
export function trustedOwner(claimed: string): string {
  const ctx = store.getStore();
  if (!ctx) {
    throw new Error(
      "ownerId was supplied outside a trusted context — refusing to act as another owner.",
    );
  }
  if (ctx.owner !== claimed) {
    // A trusted caller asking for a different tenant than it authenticated as
    // is either a bug or an attempt; neither should proceed.
    throw new Error(
      "ownerId does not match the trusted context — refusing to act as another owner.",
    );
  }
  return claimed;
}

// For code that wants the trusted owner without being handed one.
export function currentTrustedOwner(): string | null {
  return store.getStore()?.owner ?? null;
}
