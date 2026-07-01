import "server-only";
import crypto from "node:crypto";

// Constant-time string comparison to prevent timing-based secret enumeration.
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// Shared bearer guard for the FF browser-agent API surface (/api/agent/*). The
// agent is a separate service; it authenticates with AGENT_SECRET. Routes are
// public to Clerk (see src/proxy.ts) and gated here instead.
export function agentAuthorized(req: Request): boolean {
  const secret = process.env.AGENT_SECRET;
  if (!secret) return false;
  return safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}

// Shared bearer guard for cron routes (Vercel Cron sends Authorization: Bearer
// <CRON_SECRET>). Returns false when the env var is unset so unguarded envs
// stay closed rather than open.
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}
