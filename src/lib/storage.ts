import "server-only";
import { supabase } from "@/lib/supabase";

// Thin helpers over the public "property-photos" Storage bucket. Uploads use the
// service-role client (RLS bypassed); the bucket is public so the token-scoped
// portal can render images by their public URL with no auth.

export const PHOTO_BUCKET = "property-photos";

export async function uploadToBucket(
  path: string,
  bytes: Uint8Array | ArrayBuffer | Buffer,
  contentType: string,
): Promise<string> {
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

// Best-effort delete. Accepts the stored public URL and extracts the object path.
export async function removeFromBucket(publicUrl: string): Promise<void> {
  const marker = `/${PHOTO_BUCKET}/`;
  const i = publicUrl.indexOf(marker);
  if (i === -1) return; // external URL (e.g. an imported FF image) — nothing to delete
  const path = publicUrl.slice(i + marker.length);
  await supabase.storage.from(PHOTO_BUCKET).remove([path]);
}

// ---------- Guest identity documents ----------
// A separate, PRIVATE bucket. Everything above is public by design so the portal
// can render listing photos with no auth; a driver's licence or passport gets
// the opposite treatment — we store the object path and hand out short-lived
// signed URLs, so there is never a durable link to someone's ID.

export const GUEST_DOC_BUCKET = "guest-documents";

export async function uploadGuestDoc(
  path: string,
  bytes: Uint8Array | ArrayBuffer | Buffer,
  contentType: string,
): Promise<void> {
  const { error } = await supabase.storage
    .from(GUEST_DOC_BUCKET)
    .upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(error.message);
}

// Short-lived read URL for the operator. Returns null rather than throwing so a
// missing object degrades to "can't open it" instead of a 500.
export async function signedGuestDocUrl(
  path: string,
  expiresIn = 300,
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(GUEST_DOC_BUCKET)
    .createSignedUrl(path, expiresIn);
  if (error || !data) return null;
  return data.signedUrl;
}

export async function removeGuestDoc(path: string): Promise<void> {
  await supabase.storage.from(GUEST_DOC_BUCKET).remove([path]);
}
