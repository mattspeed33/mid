"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_SETTINGS,
  ENTITIES,
  type Entity,
  type EntityPref,
  type Settings,
} from "@/lib/types";

// Default per-entity display name + color, used before entity_prefs is read and
// as the fallback for any unset field. Colors mirror the seeded migration.
const ENTITY_FALLBACK: Record<Entity, { label: string; color: string }> = {
  "Auto Nova": { label: "Auto Nova", color: "oklch(0.55 0.13 285)" },
  "Novus Holdings": { label: "Novus Holdings", color: "oklch(0.56 0.11 215)" },
};

// Read the singleton settings row. Fail-soft: returns defaults before the
// migration is applied (like listEvents), so the app renders regardless.
export async function getSettings(): Promise<Settings> {
  try {
    const { data, error } = await supabase
      .from("settings")
      .select("*")
      .eq("id", true)
      .maybeSingle();
    if (error || !data) {
      if (error) console.warn("getSettings skipped:", error.message);
      return DEFAULT_SETTINGS;
    }
    return { ...DEFAULT_SETTINGS, ...(data as Partial<Settings>) };
  } catch (err) {
    console.warn("getSettings failed:", err);
    return DEFAULT_SETTINGS;
  }
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const { error } = await supabase
    .from("settings")
    .update(patch)
    .eq("id", true);
  if (error) throw new Error(error.message);
  // Brand lives in the root layout; refresh it plus the settings page.
  revalidatePath("/", "layout");
  revalidatePath("/settings");
}

export async function getEntityPrefs(): Promise<EntityPref[]> {
  try {
    // Explicit safe columns only — never select the Stripe secrets (this is
    // sent to the client).
    const { data, error } = await supabase
      .from("entity_prefs")
      .select("entity, display_name, color, updated_at");
    if (error) {
      console.warn("getEntityPrefs skipped:", error.message);
      return [];
    }
    return (data ?? []) as EntityPref[];
  } catch (err) {
    console.warn("getEntityPrefs failed:", err);
    return [];
  }
}

// Resolved label + color per entity (prefs over fallback) — convenient for the
// surfaces that render entities.
export async function getEntityPrefsMap(): Promise<
  Record<Entity, { label: string; color: string }>
> {
  const prefs = await getEntityPrefs();
  const byEntity = new Map(prefs.map((p) => [p.entity, p]));
  const out = {} as Record<Entity, { label: string; color: string }>;
  for (const e of ENTITIES) {
    const p = byEntity.get(e);
    out[e] = {
      label: p?.display_name || ENTITY_FALLBACK[e].label,
      color: p?.color || ENTITY_FALLBACK[e].color,
    };
  }
  return out;
}

export async function updateEntityPref(
  entity: Entity,
  patch: Partial<Pick<EntityPref, "display_name" | "color">>,
): Promise<void> {
  const { error } = await supabase
    .from("entity_prefs")
    .update(patch)
    .eq("entity", entity);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

// Per-entity Stripe keys. Write-only from the UI; we never read the keys back to
// the client — only booleans (configured or not).
export async function updateEntityStripe(
  entity: Entity,
  patch: { stripe_secret_key?: string | null; stripe_webhook_secret?: string | null },
): Promise<void> {
  // Treat empty strings as "leave unchanged" so a blank field doesn't wipe a key.
  const clean: Record<string, string | null> = {};
  if (patch.stripe_secret_key && patch.stripe_secret_key.trim())
    clean.stripe_secret_key = patch.stripe_secret_key.trim();
  if (patch.stripe_webhook_secret && patch.stripe_webhook_secret.trim())
    clean.stripe_webhook_secret = patch.stripe_webhook_secret.trim();
  if (Object.keys(clean).length === 0) return;
  const { error } = await supabase
    .from("entity_prefs")
    .update(clean)
    .eq("entity", entity);
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
}

export async function getEntityStripeStatus(): Promise<
  Record<string, { secret: boolean; webhook: boolean }>
> {
  const out: Record<string, { secret: boolean; webhook: boolean }> = {};
  try {
    const { data } = await supabase
      .from("entity_prefs")
      .select("entity, stripe_secret_key, stripe_webhook_secret");
    for (const row of data ?? []) {
      out[row.entity as string] = {
        secret: !!row.stripe_secret_key,
        webhook: !!row.stripe_webhook_secret,
      };
    }
  } catch (err) {
    console.warn("getEntityStripeStatus failed:", err);
  }
  return out;
}
