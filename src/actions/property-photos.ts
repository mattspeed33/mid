"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { uploadToBucket, removeFromBucket } from "@/lib/storage";
import type { PropertyPhoto } from "@/lib/types";

export async function listPropertyPhotos(
  propertyId: string,
): Promise<PropertyPhoto[]> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("property_photos")
    .select("*")
    .eq("owner_id", owner)
    .eq("property_id", propertyId)
    .order("sort_order", { ascending: true });
  if (error) {
    console.warn("listPropertyPhotos failed:", error.message);
    return [];
  }
  return (data ?? []) as PropertyPhoto[];
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
};

// Upload one photo (Server Action; receives FormData with a `file`). Stores it in
// the public bucket and records the public URL at the end of the property's order.
export async function uploadPropertyPhoto(
  propertyId: string,
  form: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0)
    return { ok: false, error: "No file." };
  if (!file.type.startsWith("image/"))
    return { ok: false, error: "Only image files are allowed." };

  // Guard: the property must belong to this owner.
  const { data: prop } = await supabase
    .from("properties")
    .select("id")
    .eq("owner_id", owner)
    .eq("id", propertyId)
    .maybeSingle();
  if (!prop) return { ok: false, error: "Property not found." };

  try {
    const ext = EXT[file.type] ?? "jpg";
    const path = `${propertyId}/${crypto.randomUUID()}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const url = await uploadToBucket(path, bytes, file.type);

    const { data: last } = await supabase
      .from("property_photos")
      .select("sort_order")
      .eq("property_id", propertyId)
      .order("sort_order", { ascending: false })
      .limit(1);
    const nextOrder = ((last?.[0]?.sort_order as number) ?? -1) + 1;

    const { error } = await supabase.from("property_photos").insert({
      owner_id: owner,
      property_id: propertyId,
      url,
      sort_order: nextOrder,
    });
    if (error) return { ok: false, error: error.message };
    revalidatePath(`/properties/${propertyId}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// Insert a photo by external URL (used by the FF import, which links FF's CDN
// images directly rather than re-uploading them).
export async function addPhotoUrl(
  ownerId: string,
  propertyId: string,
  url: string,
): Promise<void> {
  const { data: last } = await supabase
    .from("property_photos")
    .select("sort_order")
    .eq("property_id", propertyId)
    .order("sort_order", { ascending: false })
    .limit(1);
  const nextOrder = ((last?.[0]?.sort_order as number) ?? -1) + 1;
  await supabase.from("property_photos").insert({
    owner_id: ownerId,
    property_id: propertyId,
    url,
    sort_order: nextOrder,
  });
}

export async function deletePropertyPhoto(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const { data: photo } = await supabase
    .from("property_photos")
    .select("url, property_id")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (!photo) return { ok: false, error: "Photo not found." };
  await removeFromBucket(photo.url as string);
  const { error } = await supabase
    .from("property_photos")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/properties/${photo.property_id as string}`);
  return { ok: true };
}

// Persist a new display order (array of photo ids in the desired sequence).
export async function reorderPropertyPhotos(
  propertyId: string,
  orderedIds: string[],
): Promise<void> {
  const owner = await currentOwner();
  await Promise.all(
    orderedIds.map((id, i) =>
      supabase
        .from("property_photos")
        .update({ sort_order: i })
        .eq("owner_id", owner)
        .eq("id", id),
    ),
  );
  revalidatePath(`/properties/${propertyId}`);
}
