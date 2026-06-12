"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import type { IcalFeed, Platform } from "@/lib/types";

export async function listFeeds(propertyId: string): Promise<IcalFeed[]> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("ical_feeds")
    .select("*")
    .eq("owner_id", owner)
    .eq("property_id", propertyId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as IcalFeed[];
}

export async function addFeed(
  propertyId: string,
  platform: Platform,
  url: string,
): Promise<IcalFeed> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("ical_feeds")
    .insert({ owner_id: owner, property_id: propertyId, platform, url: url.trim() })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  revalidatePath(`/properties/${propertyId}`);
  return data as IcalFeed;
}

export async function deleteFeed(
  id: string,
  propertyId: string,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("ical_feeds")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`/properties/${propertyId}`);
}
