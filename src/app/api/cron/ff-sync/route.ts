import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { listMessages, getMessage } from "@/lib/gmail";
import { ingestFfFromGmail, autoArchiveStaleLeads } from "@/actions/leads";
import { retryUnsentReplies } from "@/actions/conversation";

export const dynamic = "force-dynamic";

// Email-only Furnished Finder capture. Polls each Gmail-connected owner's mailbox
// for new FF notifications, parses them into leads, and lets the AI reply in-thread
// via Gmail. No browser. Guarded by CRON_SECRET (Vercel Cron sends it as a bearer);
// an external pinger can hit it the same way if Vercel's plan caps cron frequency.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: conns } = await supabase
    .from("gmail_connections")
    .select("owner_id");

  let created = 0;
  let appended = 0;
  let skipped = 0;
  let retried = 0;
  let archived = 0;
  for (const c of conns ?? []) {
    const owner = c.owner_id as string;
    let list: { id: string; threadId: string }[] = [];
    try {
      list = await listMessages(
        owner,
        "from:furnishedfinder.com newer_than:3d",
        25,
      );
    } catch (e) {
      console.warn("ff-sync list failed", owner, e);
      continue;
    }
    // Oldest-first so a thread's turns ingest in order.
    for (const m of list.reverse()) {
      try {
        const full = await getMessage(owner, m.id);
        if (!full) continue;
        const r = await ingestFfFromGmail(owner, full);
        if (r === "created") created++;
        else if (r === "appended") appended++;
        else skipped++;
      } catch (e) {
        console.warn("ff-sync message failed", owner, m.id, e);
      }
    }
    // Re-send any replies a prior run generated but failed to deliver.
    try {
      retried += await retryUnsentReplies(owner);
    } catch (e) {
      console.warn("ff-sync retry failed", owner, e);
    }
    // Sweep stale leads (quiet >14d, non-won) off the pipeline into Archived.
    try {
      archived += await autoArchiveStaleLeads(owner);
    } catch (e) {
      console.warn("ff-sync auto-archive failed", owner, e);
    }
  }

  return NextResponse.json({
    ok: true,
    created,
    appended,
    skipped,
    retried,
    archived,
  });
}
