import "server-only";

// Shared bearer guard for the FF browser-agent API surface (/api/agent/*). The
// agent is a separate service; it authenticates with AGENT_SECRET. Routes are
// public to Clerk (see src/proxy.ts) and gated here instead.
export function agentAuthorized(req: Request): boolean {
  const secret = process.env.AGENT_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
