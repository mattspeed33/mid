"use server";

// CRUD for the per-property "home" collections (utilities, appliances, paint
// colors, flooring). Thin wrappers over Supabase, mirroring reservations.ts.
// Every mutation logs to the PARENT property's activity feed via logEvent, so
// edits to a unit's utilities/appliances show up on the property record.

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import type {
  Appliance,
  Flooring,
  PaintColor,
  Utility,
} from "@/lib/types";

type Table = "utilities" | "appliances" | "paint_colors" | "flooring";

/* ---------- generic internals (not exported: a "use server" file may only
   export async functions) ---------- */

async function listFor<T>(table: Table, propertyId: string): Promise<T[]> {
  // Fail-soft: before the migration is applied the table doesn't exist; degrade
  // to an empty list (like listEvents) so the property page still renders.
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("owner_id", owner)
      .eq("property_id", propertyId)
      .order("created_at", { ascending: true });
    if (error) {
      console.warn(`list ${table} skipped:`, error.message);
      return [];
    }
    return (data ?? []) as T[];
  } catch (err) {
    console.warn(`list ${table} failed:`, err);
    return [];
  }
}

async function insertRow<T>(
  table: Table,
  propertyId: string,
  row: Record<string, unknown>,
  detail: string,
): Promise<T> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from(table)
    .insert({ owner_id: owner, property_id: propertyId, ...row })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await logEvent({
    recordType: "property",
    recordId: propertyId,
    verb: "created",
    detail,
  });
  revalidatePath(`/properties/${propertyId}`);
  return data as T;
}

// Note: cell edits are intentionally NOT logged to the property activity feed.
// A single row gets edited cell-by-cell, so per-cell logging floods the feed
// with identical contentless entries. Only add/remove (lifecycle) are logged.
async function updateRow<T>(
  table: Table,
  propertyId: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<T> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from(table)
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  revalidatePath(`/properties/${propertyId}`);
  return data as T;
}

async function deleteRow(
  table: Table,
  propertyId: string,
  id: string,
  detail: string,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from(table)
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent({
    recordType: "property",
    recordId: propertyId,
    verb: "deleted",
    detail,
  });
  revalidatePath(`/properties/${propertyId}`);
}

/* ---------- utilities ---------- */

export async function listUtilities(propertyId: string) {
  return listFor<Utility>("utilities", propertyId);
}
export async function createUtility(propertyId: string) {
  return insertRow<Utility>(
    "utilities",
    propertyId,
    { type: "Other" },
    "Added a utility",
  );
}
export async function updateUtility(
  propertyId: string,
  id: string,
  patch: Partial<Utility>,
) {
  return updateRow<Utility>("utilities", propertyId, id, patch);
}
export async function deleteUtility(propertyId: string, id: string, label?: string) {
  return deleteRow(
    "utilities",
    propertyId,
    id,
    `Removed utility${label ? ` (${label})` : ""}`,
  );
}

/* ---------- appliances ---------- */

export async function listAppliances(propertyId: string) {
  return listFor<Appliance>("appliances", propertyId);
}
export async function createAppliance(propertyId: string) {
  return insertRow<Appliance>(
    "appliances",
    propertyId,
    { category: "Other" },
    "Added an appliance",
  );
}
export async function updateAppliance(
  propertyId: string,
  id: string,
  patch: Partial<Appliance>,
) {
  return updateRow<Appliance>("appliances", propertyId, id, patch);
}
export async function deleteAppliance(propertyId: string, id: string, label?: string) {
  return deleteRow(
    "appliances",
    propertyId,
    id,
    `Removed appliance${label ? ` (${label})` : ""}`,
  );
}

/* ---------- paint colors ---------- */

export async function listPaintColors(propertyId: string) {
  return listFor<PaintColor>("paint_colors", propertyId);
}
export async function createPaintColor(propertyId: string) {
  return insertRow<PaintColor>(
    "paint_colors",
    propertyId,
    {},
    "Added a paint color",
  );
}
export async function updatePaintColor(
  propertyId: string,
  id: string,
  patch: Partial<PaintColor>,
) {
  return updateRow<PaintColor>("paint_colors", propertyId, id, patch);
}
export async function deletePaintColor(propertyId: string, id: string, label?: string) {
  return deleteRow(
    "paint_colors",
    propertyId,
    id,
    `Removed paint color${label ? ` (${label})` : ""}`,
  );
}

/* ---------- flooring ---------- */

export async function listFlooring(propertyId: string) {
  return listFor<Flooring>("flooring", propertyId);
}
export async function createFlooring(propertyId: string) {
  return insertRow<Flooring>("flooring", propertyId, {}, "Added flooring");
}
export async function updateFlooring(
  propertyId: string,
  id: string,
  patch: Partial<Flooring>,
) {
  return updateRow<Flooring>("flooring", propertyId, id, patch);
}
export async function deleteFlooring(propertyId: string, id: string, label?: string) {
  return deleteRow(
    "flooring",
    propertyId,
    id,
    `Removed flooring${label ? ` (${label})` : ""}`,
  );
}
