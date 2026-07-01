import { NextResponse } from "next/server";
import { runDueAutomations } from "@/actions/automations";
import { cronAuthorized } from "@/lib/agent-auth";

export const dynamic = "force-dynamic";

// Daily automated guest emails. Guarded by CRON_SECRET (Vercel Cron sends
// Authorization: Bearer <CRON_SECRET>).
export async function GET(req: Request) {
  if (!cronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runDueAutomations();
  return NextResponse.json(result);
}
