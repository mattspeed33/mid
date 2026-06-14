import { NextResponse } from "next/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { ingestLeadReply } from "@/actions/conversation";

export const dynamic = "force-dynamic";

// The FF browser agent posts a tenant's new in-thread message here. We match it to
// the lead by its FF thread URL (externalId) and let the AI take the next turn.
// Bearer AGENT_SECRET.
export async function POST(req: Request) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: { ownerId?: string; externalId?: string; body?: string } | null = null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const { ownerId, externalId, body: text } = body ?? {};
  if (!ownerId || !externalId || !text) {
    return NextResponse.json(
      { error: "ownerId, externalId, and body are required" },
      { status: 400 },
    );
  }
  const matched = await ingestLeadReply(ownerId, externalId, text);
  return NextResponse.json({ ok: true, matched });
}
