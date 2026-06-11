import { NextResponse } from "next/server";
import { runDueAutomations } from "@/actions/automations";

export const dynamic = "force-dynamic";

// Daily automated guest emails. Guarded by CRON_SECRET so it can't be triggered
// publicly. Enable in Vercel: set CRON_SECRET and keep the vercel.json crons
// entry { "path": "/api/cron/send-emails", "schedule": "0 14 * * *" }.
// (Vercel Cron sends Authorization: Bearer <CRON_SECRET>.)
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runDueAutomations();
  return NextResponse.json(result);
}
