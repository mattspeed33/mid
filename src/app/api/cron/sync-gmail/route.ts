import { NextResponse } from "next/server";
import { syncAllGmail } from "@/lib/gmail";

export const dynamic = "force-dynamic";

// Background Gmail reply sync across all connected owners. Guarded by CRON_SECRET.
// The inbox also syncs on load, so this is the backstop for when no one's looking
// (and to feed future reply-triggered automations). Vercel cron sends
// Authorization: Bearer <CRON_SECRET>.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await syncAllGmail();
  return NextResponse.json(result);
}
