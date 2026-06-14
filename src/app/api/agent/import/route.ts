import { NextResponse } from "next/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { importFfThreads, type ImportThread } from "@/actions/conversation";

export const dynamic = "force-dynamic";

// The FF browser agent posts the conversations it scraped from the inbox. Each is
// upserted into the pipeline as a load-only lead (the AI won't message imported
// leads until the operator engages). Bearer AGENT_SECRET.
export async function POST(req: Request) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: { ownerId?: string; threads?: ImportThread[] } | null = null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const ownerId = body?.ownerId;
  const threads = Array.isArray(body?.threads) ? body.threads : null;
  if (!ownerId || !threads) {
    return NextResponse.json(
      { error: "ownerId and threads[] are required" },
      { status: 400 },
    );
  }
  const summary = await importFfThreads(ownerId, threads);
  return NextResponse.json({ ok: true, ...summary });
}
