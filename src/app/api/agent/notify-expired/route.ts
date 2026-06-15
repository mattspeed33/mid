import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { agentAuthorized } from "@/lib/agent-auth";
import { supabase } from "@/lib/supabase";
import { bodyToHtml, deliverEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

// The worker calls this when an owner's Furnished Finder session has expired, so
// the agent can no longer act for them. We email the owner (their Clerk login
// address) a reconnect link. Bearer AGENT_SECRET. Fires once per expiry (the
// worker only detects the connected→expired transition).
export async function POST(req: Request) {
  if (!agentAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let ownerId: string | undefined;
  try {
    ownerId = (await req.json())?.ownerId;
  } catch {
    /* ownerId checked below */
  }
  if (!ownerId) {
    return NextResponse.json({ error: "ownerId required" }, { status: 400 });
  }

  try {
    // Owner's email from Clerk.
    const client = await clerkClient();
    const user = await client.users.getUser(ownerId);
    const to =
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)
        ?.emailAddress ?? user.emailAddresses[0]?.emailAddress;
    if (!to) return NextResponse.json({ ok: true, emailed: false });

    // Sender settings (same shape deliverEmail expects).
    const { data } = await supabase
      .from("settings")
      .select("from_email, from_name, company_name, inbound_domain, reply_to")
      .eq("owner_id", ownerId)
      .maybeSingle();
    const settings = {
      from_email: (data?.from_email as string) ?? null,
      from_name: (data?.from_name as string) ?? null,
      company_name: (data?.company_name as string) ?? "Modernova",
      inbound_domain: (data?.inbound_domain as string) ?? null,
      reply_to: (data?.reply_to as string) ?? null,
    };

    const origin = new URL(req.url).origin;
    const text = `Heads up — your Furnished Finder connection needs to be reconnected. Until you do, new FF messages won't be imported and the AI can't reply.\n\nReconnect here (takes ~30 seconds):\n${origin}/settings\n\n— ${settings.company_name}`;

    const res = await deliverEmail(ownerId, {
      to,
      subject: "Reconnect your Furnished Finder",
      html: bodyToHtml(text, settings.company_name),
      settings,
      replyToToken: null,
    });
    return NextResponse.json({ ok: true, emailed: !res.error });
  } catch (e) {
    console.warn(
      "notify-expired failed:",
      e instanceof Error ? e.message : String(e),
    );
    return NextResponse.json({ ok: true, emailed: false });
  }
}
