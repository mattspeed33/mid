import { NextResponse } from "next/server";
import { syncAllFeeds } from "@/actions/reservations";

export const dynamic = "force-dynamic";

// Optional scheduled iCal sync. Guarded by CRON_SECRET so it can't be triggered
// publicly. To enable: set CRON_SECRET in Vercel and add to vercel.json:
//   { "crons": [{ "path": "/api/cron/sync-ical", "schedule": "0 8 * * *" }] }
// (Vercel Cron sends Authorization: Bearer <CRON_SECRET>.) Until enabled, the
// in-app "Sync feeds" buttons cover syncing on demand.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await syncAllFeeds();
  return NextResponse.json(result);
}
