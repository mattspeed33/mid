import { NextResponse } from "next/server";
import { runDueAutomations } from "@/actions/automations";
import { syncAllGmail } from "@/lib/gmail";

export const dynamic = "force-dynamic";

// Daily cron: run due automations AND back-stop the Gmail reply sync (the inbox
// also syncs on load). Folded together to stay within the Hobby plan's 2-cron
// limit. Guarded by CRON_SECRET (Vercel Cron sends Authorization: Bearer ...).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const automations = await runDueAutomations();
  let gmail: Awaited<ReturnType<typeof syncAllGmail>> | { error: string };
  try {
    gmail = await syncAllGmail();
  } catch (e) {
    gmail = { error: e instanceof Error ? e.message : String(e) };
  }
  return NextResponse.json({ automations, gmail });
}
