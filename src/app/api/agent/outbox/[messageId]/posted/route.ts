import { NextResponse } from "next/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { markMessagePosted } from "@/actions/conversation";

export const dynamic = "force-dynamic";

// The FF browser agent confirms it posted an outbound turn into the FF thread.
// Bearer AGENT_SECRET; body carries { ownerId }.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ messageId: string }> },
) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { messageId } = await params;
  let ownerId: string | undefined;
  try {
    ownerId = (await req.json())?.ownerId;
  } catch {
    /* ownerId required below */
  }
  if (!ownerId) {
    return NextResponse.json({ error: "ownerId required" }, { status: 400 });
  }
  await markMessagePosted(ownerId, messageId);
  return NextResponse.json({ ok: true });
}
