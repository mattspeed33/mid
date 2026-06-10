"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import type { IcalFeed, Platform } from "@/lib/types";

export async function listFeeds(propertyId: string): Promise<IcalFeed[]> {
  const { data, error } = await supabase
    .from("ical_feeds")
    .select("*")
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
  const { data, error } = await supabase
    .from("ical_feeds")
    .insert({ property_id: propertyId, platform, url: url.trim() })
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
  const { error } = await supabase.from("ical_feeds").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`/properties/${propertyId}`);
}
