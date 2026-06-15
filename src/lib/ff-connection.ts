import "server-only";
import { supabase } from "@/lib/supabase";
import type { FfConnection } from "@/lib/types";

// Per-owner Furnished Finder connection row (Browserbase context). Read/write
// helpers shared by the app's connect actions; the worker has its own copy.

export async function getFfConnection(
  owner: string,
): Promise<FfConnection | null> {
  const { data } = await supabase
    .from("ff_connections")
    .select("*")
    .eq("owner_id", owner)
    .maybeSingle();
  return (data as FfConnection) ?? null;
}

export async function upsertFfConnection(
  owner: string,
  patch: Partial<Omit<FfConnection, "owner_id" | "created_at" | "updated_at">>,
): Promise<void> {
  const { error } = await supabase
    .from("ff_connections")
    .upsert({ owner_id: owner, ...patch }, { onConflict: "owner_id" });
  if (error) throw new Error(error.message);
}
