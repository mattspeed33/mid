import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { currentOwnerOrNull } from "@/lib/owner";
import { signedGuestDocUrl } from "@/lib/storage";
import type { GuestIntake } from "@/lib/types";

// Operator's view of a guest's identity document.
//
// The document lives in the private guest-documents bucket, so there is no
// durable URL to it anywhere — this mints a 5-minute signed one on demand and
// redirects. Not listed in proxy.ts's isPublicRoute, so Clerk already rejects
// anyone signed out; the owner_id check below is what stops one signed-in
// operator from reading another's.
const SIGNED_URL_TTL = 300;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ intakeId: string }> },
) {
  const owner = await currentOwnerOrNull();
  if (!owner) return new NextResponse("Not found", { status: 404 });

  const { intakeId } = await params;
  const { data } = await supabase
    .from("guest_intakes")
    .select("id, owner_id, id_doc_path")
    .eq("owner_id", owner)
    .eq("id", intakeId)
    .maybeSingle();

  const intake = data as Pick<GuestIntake, "id" | "owner_id" | "id_doc_path"> | null;
  // Same 404 whether the intake belongs to someone else or has no document —
  // a distinct "forbidden" would confirm the id exists.
  if (!intake?.id_doc_path) return new NextResponse("Not found", { status: 404 });

  const url = await signedGuestDocUrl(intake.id_doc_path, SIGNED_URL_TTL);
  if (!url) return new NextResponse("Document unavailable", { status: 404 });

  // no-store so the short-lived URL never lands in a shared cache.
  return NextResponse.redirect(url, {
    headers: { "Cache-Control": "no-store, private" },
  });
}
