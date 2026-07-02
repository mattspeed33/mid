"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent, logPatch } from "@/actions/events";
import { getSettings } from "@/actions/settings";
import { buildPropertyFacts } from "@/lib/lead-context";
import { htmlToText } from "@/lib/email-text";
import {
  generatePropertyListingAI,
  extractFfListingAI,
  type ListingImage,
} from "@/lib/property-ai";
import { listPropertyPhotos } from "@/actions/property-photos";
import { addPhotoUrl } from "@/lib/photo-helpers";
import type { Property, PropertyInput } from "@/lib/types";

export async function listProperties(): Promise<Property[]> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("owner_id", owner)
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Property[];
}

export async function getProperty(id: string): Promise<Property | null> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Property) ?? null;
}

// Creates a property with sensible defaults; the detail page handles the rest
// via inline editing. Returns the new row.
export async function createProperty(): Promise<Property> {
  const owner = await currentOwner();
  const settings = await getSettings();
  const { data, error } = await supabase
    .from("properties")
    .insert({
      owner_id: owner,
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

// One-shot create-with-fields for the onboarding wizard, which collects a few
// fields up front instead of creating a stub and editing inline afterward.
// Composes the two existing actions — no new database logic.
export async function createOnboardingProperty(
  input: Partial<PropertyInput>,
): Promise<Property> {
  const created = await createProperty();
  if (Object.keys(input).length === 0) return created;
  return updateProperty(created.id, input);
}

// Patches one or more fields. Used by inline editing on the detail page.
export async function updateProperty(
  id: string,
  patch: Partial<PropertyInput>,
): Promise<Property> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("properties")
    .update(patch)
    .eq("owner_id", owner)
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
  const owner = await currentOwner();
  const { error } = await supabase
    .from("properties")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/properties");
}

/* ---------- listing content: AI description + FF import ---------- */

const VISION_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

// Fetch a photo URL and return it as a Claude vision image block (or null if the
// fetch fails or the type isn't vision-supported, e.g. HEIC).
async function fetchImage(url: string): Promise<ListingImage | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const mediaType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!VISION_TYPES.has(mediaType)) return null;
    const base64 = Buffer.from(await res.arrayBuffer()).toString("base64");
    return { mediaType: mediaType as ListingImage["mediaType"], base64 };
  } catch {
    return null;
  }
}

// Generate (and save) the listing headline/description/amenities from the property
// facts + up to 6 uploaded photos (vision) + any pasted FF text.
export async function generateDescription(
  id: string,
  opts?: { pastedText?: string | null },
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const property = await getProperty(id);
  if (!property) return { ok: false, error: "Property not found." };

  const facts = await buildPropertyFacts(owner, property);
  const photos = await listPropertyPhotos(id);
  // Send up to 16 photos to Claude's vision so the description reflects more of the
  // space (cost-bounded; the model lib caps at 20 as a hard guard).
  const images = (
    await Promise.all(photos.slice(0, 16).map((p) => fetchImage(p.url)))
  ).filter((x): x is ListingImage => x !== null);

  const result = await generatePropertyListingAI({
    facts,
    images,
    pastedText: opts?.pastedText ?? null,
  });
  if (!result)
    return {
      ok: false,
      error: "Couldn't generate a description (AI unavailable). Try again shortly.",
    };

  await updateProperty(id, {
    headline: result.headline || null,
    description: result.description || null,
    amenities: result.amenities ?? [],
  });
  return { ok: true };
}

// Best-effort import from a FurnishedFinder listing URL. FF blocks bots via
// Cloudflare, so a server-side fetch often fails — we save the URL regardless and
// return a clear error when the page can't be read, so the operator falls back to
// photos / pasted text.
export async function importFromFurnishedFinder(
  id: string,
  url: string,
): Promise<{ ok: boolean; error?: string; photos?: number }> {
  const owner = await currentOwner();
  const trimmed = url.trim();
  if (!/^https?:\/\/(www\.)?furnishedfinder\.com/i.test(trimmed))
    return { ok: false, error: "Enter a furnishedfinder.com listing URL." };

  await updateProperty(id, { furnishedfinder_url: trimmed });

  let html: string;
  try {
    const res = await fetch(trimmed, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
    });
    if (!res.ok)
      return {
        ok: false,
        error: `FurnishedFinder blocked the import (HTTP ${res.status}). Upload photos or paste your listing text instead.`,
      };
    html = await res.text();
  } catch {
    return {
      ok: false,
      error:
        "Couldn't reach FurnishedFinder (it blocks automated fetches). Upload photos or paste your listing text instead.",
    };
  }

  if (/just a moment|cf-browser-verification|challenge-platform/i.test(html))
    return {
      ok: false,
      error:
        "FurnishedFinder served a bot check, so the page couldn't be read. Upload photos or paste your listing text instead.",
    };

  const text = htmlToText(html);
  const extracted = await extractFfListingAI(text);
  if (extracted) {
    const patch: Partial<PropertyInput> = {};
    if (extracted.headline) patch.headline = extracted.headline;
    if (extracted.description) patch.description = extracted.description;
    if (extracted.amenities?.length) patch.amenities = extracted.amenities;
    if (Object.keys(patch).length) await updateProperty(id, patch);
  }

  // Best-effort: pull listing image URLs (og:image + obvious gallery images) and
  // link them directly (no re-upload).
  const urls = new Set<string>();
  const og = html.match(
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
  );
  if (og?.[1]) urls.add(og[1]);
  for (const m of html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
    const src = m[1];
    if (/\.(jpe?g|png|webp)(\?|$)/i.test(src) && /^https?:\/\//.test(src))
      urls.add(src);
    if (urls.size >= 12) break;
  }
  let added = 0;
  for (const u of urls) {
    await addPhotoUrl(owner, id, u);
    added++;
  }

  revalidatePath(`/properties/${id}`);
  return { ok: true, photos: added };
}
