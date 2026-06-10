import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase client using the service-role key. This module must
// never be imported into a Client Component — `server-only` enforces that at
// build time. All DB access flows through Server Actions / Server Components,
// so no key is ever shipped to the browser. RLS is off in V1 (single user).
//
// The client is created lazily on first use so that `next build` (which
// imports route modules to collect metadata) doesn't fail when .env.local is
// not yet filled in. The env check fires only when a query actually runs.

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Set them in .env.local.",
    );
  }
  client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

// Proxy so existing `supabase.from(...)` call sites work unchanged while the
// underlying client stays lazily initialized.
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, receiver) {
    const c = getClient();
    const value = Reflect.get(c as object, prop, receiver);
    return typeof value === "function" ? value.bind(c) : value;
  },
});
