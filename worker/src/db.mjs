import { createClient } from "@supabase/supabase-js";
import { CONFIG } from "./config.mjs";

// Service-role Supabase client — the worker reads connected owners and updates
// connection health directly.
const supabase = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
  auth: { persistSession: false },
});

export async function listConnectedOwners() {
  const { data, error } = await supabase
    .from("ff_connections")
    .select("owner_id, context_id")
    .eq("status", "connected")
    .not("context_id", "is", null);
  if (error) throw new Error(error.message);
  return data ?? [];
}

// One owner's connection (for the event-driven /run path).
export async function getConnection(owner) {
  const { data, error } = await supabase
    .from("ff_connections")
    .select("owner_id, auth_context, status")
    .eq("owner_id", owner)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

// Persist refreshed auth (cookies + localStorage) captured after a successful run.
export async function updateAuthContext(owner, authContext) {
  await supabase
    .from("ff_connections")
    .update({ auth_context: authContext })
    .eq("owner_id", owner);
}

export async function markSynced(owner) {
  await supabase
    .from("ff_connections")
    .update({ status: "connected", last_synced_at: new Date().toISOString(), last_error: null })
    .eq("owner_id", owner);
}

export async function markExpired(owner, reason) {
  await supabase
    .from("ff_connections")
    .update({ status: "expired", last_error: reason })
    .eq("owner_id", owner);
}

export async function markError(owner, reason) {
  await supabase
    .from("ff_connections")
    .update({ status: "error", last_error: reason })
    .eq("owner_id", owner);
}
