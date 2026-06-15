import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Dependency-free .env loader so the worker runs with plain `node src/index.mjs`.
const here = dirname(fileURLToPath(import.meta.url));
const envPath = join(here, "..", ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    )
      v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

function req(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`[config] missing required env: ${name}`);
    process.exit(1);
  }
  return v;
}

export const CONFIG = {
  appUrl: (process.env.APP_URL || "https://mid-sable.vercel.app").replace(/\/$/, ""),
  agentSecret: req("AGENT_SECRET"),
  supabaseUrl: req("SUPABASE_URL"),
  supabaseKey: req("SUPABASE_SERVICE_ROLE_KEY"),
  browserbaseApiKey: req("BROWSERBASE_API_KEY"),
  browserbaseProjectId: req("BROWSERBASE_PROJECT_ID"),
  syncIntervalMs: Number(process.env.SYNC_INTERVAL || 300000),
  concurrency: Number(process.env.CONCURRENCY || 3),
  maxImport: Number(process.env.MAX_IMPORT || 60),
  ffMessagesUrl:
    process.env.FF_MESSAGES_URL ||
    "https://www.furnishedfinder.com/members/tenant-message",
};
