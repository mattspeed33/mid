"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { encryptSecret } from "@/lib/crypto";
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

// Read this owner's settings row. Fail-soft: returns defaults before the
// migration is applied or before the owner has saved anything, so the app
// renders regardless.
export async function getSettings(): Promise<Settings> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("settings")
      .select("*")
      .eq("owner_id", owner)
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
  const owner = await currentOwner();
  // Upsert so a brand-new owner's first save creates their row.
  const { error } = await supabase
    .from("settings")
    .upsert({ owner_id: owner, ...patch }, { onConflict: "owner_id" });
  if (error) throw new Error(error.message);
  // Brand lives in the root layout; refresh it plus the settings page.
  revalidatePath("/", "layout");
  revalidatePath("/settings");
}

// Marks the onboarding wizard done (Finish or Skip both call this). Idempotent —
// safe to call again on an already-onboarded owner.
export async function completeOnboarding(): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("settings")
    .upsert(
      { owner_id: owner, onboarded_at: new Date().toISOString() },
      { onConflict: "owner_id" },
    );
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

export async function getEntityPrefs(): Promise<EntityPref[]> {
  try {
    const owner = await currentOwner();
    // Explicit safe columns only — never select the Stripe secrets (this is
    // sent to the client).
    const { data, error } = await supabase
      .from("entity_prefs")
      .select("entity, display_name, color, updated_at")
      .eq("owner_id", owner);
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
  const owner = await currentOwner();
  const { error } = await supabase
    .from("entity_prefs")
    .upsert(
      { owner_id: owner, entity, ...patch },
      { onConflict: "owner_id,entity" },
    );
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
  // Secrets are encrypted at rest (AES-256-GCM) via encryptSecret — the same
  // treatment Gmail tokens get. In production a missing TOKEN_ENC_KEY makes this
  // throw rather than persist a plaintext key (fail closed).
  const clean: Record<string, string | null> = {};
  if (patch.stripe_secret_key && patch.stripe_secret_key.trim())
    clean.stripe_secret_key = encryptSecret(patch.stripe_secret_key.trim());
  if (patch.stripe_webhook_secret && patch.stripe_webhook_secret.trim())
    clean.stripe_webhook_secret = encryptSecret(patch.stripe_webhook_secret.trim());
  if (Object.keys(clean).length === 0) return;
  const owner = await currentOwner();
  const { error } = await supabase
    .from("entity_prefs")
    .upsert(
      { owner_id: owner, entity, ...clean },
      { onConflict: "owner_id,entity" },
    );
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
}

export async function getEntityStripeStatus(): Promise<
  Record<string, { secret: boolean; webhook: boolean }>
> {
  const out: Record<string, { secret: boolean; webhook: boolean }> = {};
  try {
    const owner = await currentOwner();
    const { data } = await supabase
      .from("entity_prefs")
      .select("entity, stripe_secret_key, stripe_webhook_secret")
      .eq("owner_id", owner);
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
