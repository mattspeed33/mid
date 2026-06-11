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
    const { data, error } = await supabase.from("entity_prefs").select("*");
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
