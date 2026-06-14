import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Dependency-free .env loader: read agent/.env (if present) into process.env so
// the agent runs with a plain `node src/...` — no dotenv, no build step.
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const envPath = join(root, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    const key = m[1];
    let val = m[2];
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function required(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`[config] Missing required env: ${name} (see .env.example)`);
    process.exit(1);
  }
  return v;
}

export const STORAGE_STATE = join(root, "storageState.json");

export const CONFIG = {
  appUrl: (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, ""),
  agentSecret: required("AGENT_SECRET"),
  ownerId: required("OWNER_ID"),
  ffLoginUrl: process.env.FF_LOGIN_URL || "https://www.furnishedfinder.com/login",
  ffMessagesUrl:
    process.env.FF_MESSAGES_URL ||
    "https://www.furnishedfinder.com/members/tenant-message",
  pollMs: Number(process.env.POLL_MS || 60000),
  headless: String(process.env.HEADLESS ?? "true").toLowerCase() !== "false",
  maxImport: Number(process.env.MAX_IMPORT || 60),
};
