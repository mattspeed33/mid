import { NextResponse } from "next/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { createLeadFromAgent } from "@/actions/leads";
import type { LeadIngestPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

// The FF browser agent posts new inquiries here. Bearer AGENT_SECRET. Body carries
// the owner the lead belongs to plus the parsed inquiry fields.
export async function POST(req: Request) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: (LeadIngestPayload & { ownerId?: string }) | null = null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const ownerId = body?.ownerId;
  if (!ownerId) {
    return NextResponse.json({ error: "ownerId required" }, { status: 400 });
  }
  try {
    const { leadId, portalUrl } = await createLeadFromAgent(ownerId, {
      source: body?.source,
      guestName: body?.guestName,
      guestEmail: body?.guestEmail,
      phone: body?.phone,
      message: body?.message,
      desiredCheckIn: body?.desiredCheckIn,
      desiredCheckOut: body?.desiredCheckOut,
      propertyId: body?.propertyId,
      externalId: body?.externalId,
      rawEmail: body?.rawEmail,
      needsReview: body?.needsReview,
    });
    return NextResponse.json({ ok: true, leadId, portalUrl });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
