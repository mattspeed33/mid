"use server";

import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import type { StatusTone } from "@/components/status";

// The "what has the AI done for me" surface that fronts the pipeline. Metrics are
// computed from concrete columns (not by parsing event text, which would be
// fragile); the activity feed reads the record_events log. Both are fail-soft so a
// fresh / pre-migration instance just shows zeros and an empty feed.

const RANGE_DAYS = 30;

// Minutes of manual work each AI step saves the operator — a deliberately modest,
// honest heuristic so "time saved" reads as credible, not inflated.
const MIN_PER_HANDLED = 8; // enrich + score + triage a fresh inquiry
const MIN_PER_REPLY = 8; // read context, compose, and send a real reply

export interface AgentMetrics {
  leadsHandled: number;
  qualifiedRouted: number;
  repliesSent: number;
  hoursSaved: number;
  rangeDays: number;
}

export interface AiActivityItem {
  id: string;
  leadId: string;
  guestName: string | null;
  detail: string;
  tone: StatusTone;
  createdAt: string;
}

function cutoffISO(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export async function computeAgentMetrics(): Promise<AgentMetrics> {
  const empty: AgentMetrics = {
    leadsHandled: 0,
    qualifiedRouted: 0,
    repliesSent: 0,
    hoursSaved: 0,
    rangeDays: RANGE_DAYS,
  };
  try {
    const owner = await currentOwner();
    const cutoff = cutoffISO(RANGE_DAYS);

    // Leads the AI enriched + scored in the window, and how many it qualified
    // (A/B tier) to move forward.
    const { data: scored } = await supabase
      .from("leads")
      .select("score_tier")
      .eq("owner_id", owner)
      .gte("scored_at", cutoff);
    const leadsHandled = scored?.length ?? 0;
    const qualifiedRouted = (scored ?? []).filter(
      (l) => l.score_tier === "A" || l.score_tier === "B",
    ).length;

    // Replies the AI generated in the window (queued or sent).
    const { count: replyCount } = await supabase
      .from("lead_messages")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", owner)
      .eq("direction", "out")
      .eq("ai_generated", true)
      .gte("created_at", cutoff);
    const repliesSent = replyCount ?? 0;

    const hoursSaved =
      Math.round(
        ((leadsHandled * MIN_PER_HANDLED + repliesSent * MIN_PER_REPLY) / 60) *
          10,
      ) / 10;

    return {
      leadsHandled,
      qualifiedRouted,
      repliesSent,
      hoursSaved,
      rangeDays: RANGE_DAYS,
    };
  } catch (e) {
    console.warn("computeAgentMetrics failed:", e);
    return empty;
  }
}

// Map an event to a status glyph tone so the feed reads at a glance.
function toneFor(detail: string, verb: string): StatusTone {
  const d = detail.toLowerCase();
  if (d.includes("escalat")) return "pending";
  if (verb === "sent" || d.includes("replied")) return "success";
  if (d.includes("scored") || d.includes("enrich")) return "info";
  if (d.includes("imported")) return "info";
  return "neutral";
}

export async function listAiActivity(limit = 12): Promise<AiActivityItem[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("record_events")
      .select("id, record_id, actor, verb, detail, created_at")
      .eq("owner_id", owner)
      .eq("record_type", "lead")
      .in("actor", ["AI", "FF agent"])
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];

    // Resolve lead names in one batched query for the rows we're showing.
    const leadIds = [...new Set(data.map((e) => e.record_id as string))];
    const names: Record<string, string | null> = {};
    if (leadIds.length) {
      const { data: leads } = await supabase
        .from("leads")
        .select("id, guest_name")
        .in("id", leadIds);
      for (const l of leads ?? [])
        names[l.id as string] = (l.guest_name as string) ?? null;
    }

    return data.map((e) => ({
      id: e.id as string,
      leadId: e.record_id as string,
      guestName: names[e.record_id as string] ?? null,
      detail: (e.detail as string) ?? "Updated",
      tone: toneFor((e.detail as string) ?? "", e.verb as string),
      createdAt: e.created_at as string,
    }));
  } catch (e) {
    console.warn("listAiActivity failed:", e);
    return [];
  }
}
