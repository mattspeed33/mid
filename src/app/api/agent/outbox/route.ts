import { NextResponse } from "next/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { listOutbox } from "@/actions/conversation";

export const dynamic = "force-dynamic";

// The FF browser agent pulls approved/sent replies that still need to be posted
// back on Furnished Finder. Bearer AGENT_SECRET; scoped to ?ownerId=.
export async function GET(req: Request) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ownerId = new URL(req.url).searchParams.get("ownerId");
  if (!ownerId) {
    return NextResponse.json({ error: "ownerId required" }, { status: 400 });
  }
  const items = await listOutbox(ownerId);
  return NextResponse.json({ ok: true, items });
}
