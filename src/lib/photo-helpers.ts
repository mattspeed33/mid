import "server-only";
import { supabase } from "@/lib/supabase";

// Internal helper for adding a photo URL to a property's photo list with the
// next sequential sort_order. Kept in a server-only module (not a "use server"
// action file) so it can't be promoted to a server action and called with an
// arbitrary ownerId from client code.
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
