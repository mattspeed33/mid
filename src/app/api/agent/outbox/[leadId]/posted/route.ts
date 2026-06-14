import { NextResponse } from "next/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { markFfPosted } from "@/actions/leads";

export const dynamic = "force-dynamic";

// The FF browser agent confirms it posted a reply back on Furnished Finder.
// Bearer AGENT_SECRET; body carries { ownerId }.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ leadId: string }> },
) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { leadId } = await params;
  let ownerId: string | undefined;
  try {
    ownerId = (await req.json())?.ownerId;
  } catch {
    /* body optional-ish; ownerId required below */
  }
  if (!ownerId) {
    return NextResponse.json({ error: "ownerId required" }, { status: 400 });
  }
  await markFfPosted(ownerId, leadId);
  return NextResponse.json({ ok: true });
}
