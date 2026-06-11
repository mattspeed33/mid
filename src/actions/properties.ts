"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { logEvent, logPatch } from "@/actions/events";
import { getSettings } from "@/actions/settings";
import type { Property, PropertyInput } from "@/lib/types";

export async function listProperties(): Promise<Property[]> {
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Property[];
}

export async function getProperty(id: string): Promise<Property | null> {
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Property) ?? null;
}

// Creates a property with sensible defaults; the detail page handles the rest
// via inline editing. Returns the new row.
export async function createProperty(): Promise<Property> {
  const settings = await getSettings();
  const { data, error } = await supabase
    .from("properties")
    .insert({
      name: "Untitled property",
      entity: settings.default_entity ?? "Auto Nova",
      strategy: "MTR",
      status: "Active",
      cleaning_fee: settings.default_cleaning_fee,
      pet_fee: settings.default_pet_fee,
      check_in_time: settings.default_check_in_time,
      check_out_time: settings.default_check_out_time,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await logEvent({
    recordType: "property",
    recordId: data.id,
    verb: "created",
    detail: "Created property",
  });
  revalidatePath("/properties");
  return data as Property;
}

// Patches one or more fields. Used by inline editing on the detail page.
export async function updateProperty(
  id: string,
  patch: Partial<PropertyInput>,
): Promise<Property> {
  const { data, error } = await supabase
    .from("properties")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await logPatch("property", id, patch);
  revalidatePath("/properties");
  revalidatePath(`/properties/${id}`);
  return data as Property;
}

export async function deleteProperty(id: string): Promise<void> {
  const { error } = await supabase.from("properties").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/properties");
}
