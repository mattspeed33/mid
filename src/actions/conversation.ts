"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import { converseAI, type ConverseTurn } from "@/lib/converse-ai";
import { enrichLeadAI, scoreLeadAI } from "@/lib/lead-ai";
import {
  appOrigin,
  buildKB,
  buildPropertyFacts,
  floorPriceFor,
  loadOwnerSettings,
  loadProperty,
  portalUrl,
  propertyAvailable,
  vacancyAnalysis,
} from "@/lib/lead-context";
import type { Lead, LeadMessage, LeadMessageDirection } from "@/lib/types";

/* ---------- message storage ---------- */

// Append one turn to a lead's FF conversation. Inbound turns are already live on
// FF (posted_at = now); outbound turns default to queued (posted_at = null) for
// the browser agent to post.
export async function appendLeadMessage(
  ownerId: string,
  leadId: string,
  direction: LeadMessageDirection,
  body: string,
  opts?: { aiGenerated?: boolean; posted?: boolean },
): Promise<string | null> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("lead_messages")
    .insert({
      owner_id: ownerId,
      lead_id: leadId,
      direction,
      body,
      ai_generated: opts?.aiGenerated ?? direction === "out",
      posted_at: opts?.posted || direction === "in" ? now : null,
    })
    .select("id")
    .single();
  if (error) {
    console.warn("appendLeadMessage failed:", error.message);
    return null;
  }
  await supabase.from("leads").update({ last_activity_at: now }).eq("id", leadId);
  return data.id as string;
}

export async function listLeadMessages(leadId: string): Promise<LeadMessage[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("lead_messages")
      .select("*")
      .eq("owner_id", owner)
      .eq("lead_id", leadId)
      .order("created_at", { ascending: true });
    if (error) return [];
    return (data ?? []) as LeadMessage[];
  } catch {
    return [];
  }
}

/* ---------- enrich + score (no reply) ---------- */

// Populate tier/profile on a fresh lead. Reply generation is the conversation
// engine's job (advanceConversation), kept separate so capture can do both.
export async function enrichAndScoreLead(leadId: string): Promise<void> {
  const { data: leadRow } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .maybeSingle();
  if (!leadRow) return;
  const lead = leadRow as Lead;
  const owner = lead.owner_id;
  const property = await loadProperty(owner, lead.property_id);

  const enrichment = await enrichLeadAI({
    message: lead.inquiry_message,
    guestName: lead.guest_name,
    desiredCheckIn: lead.desired_check_in,
    desiredCheckOut: lead.desired_check_out,
    source: lead.source,
    rawEmail: lead.raw_email,
  });
  const available = await propertyAvailable(owner, lead);
  const score = await scoreLeadAI({
    message: lead.inquiry_message,
    desiredCheckIn: lead.desired_check_in,
    desiredCheckOut: lead.desired_check_out,
    monthlyRent: property?.monthly_rent ?? null,
    enrichment,
    propertyAvailable: available,
  });

  const now = new Date().toISOString();
  await supabase
    .from("leads")
    .update({
      profession: enrichment.profession,
      employer: enrichment.employer,
      profile_summary: enrichment.profile_summary,
      enrichment: enrichment as unknown as Record<string, unknown>,
      enriched_at: now,
      score: score.score,
      score_tier: score.tier,
      score_reasons: score.reasons,
      scored_at: now,
    })
    .eq("id", leadId);
}

/* ---------- the conversation loop ---------- */

// The autonomous turn: read the whole thread + KB + property, decide the next
// move, and act. Auto mode queues the reply for the agent; review mode stages it
// for one-tap approval; escalation pauses for the operator. Resolves owner from
// the lead row so it runs session-less (agent/webhook) and in-session alike.
export async function advanceConversation(leadId: string): Promise<void> {
  const { data: leadRow } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .maybeSingle();
  if (!leadRow) return;
  const lead = leadRow as Lead;
  const owner = lead.owner_id;

  const settings = await loadOwnerSettings(owner);
  const property = await loadProperty(owner, lead.property_id);

  const { data: msgs } = await supabase
    .from("lead_messages")
    .select("direction, body")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: true });
  const history: ConverseTurn[] = (msgs ?? []).map((m) => ({
    role: m.direction === "in" ? "tenant" : "host",
    text: m.body as string,
  }));
  if (history.length === 0 && lead.inquiry_message) {
    history.push({ role: "tenant", text: lead.inquiry_message });
  }

  const origin = await appOrigin();
  const result = await converseAI({
    history,
    guestName: lead.guest_name,
    kb: buildKB(settings),
    propertyFacts: await buildPropertyFacts(owner, property),
    terms: {
      monthlyRent: property?.monthly_rent ?? null,
      floorPrice: floorPriceFor(property, settings),
      cleaningFee: property?.cleaning_fee ?? null,
      petFee: property?.pet_fee ?? null,
      checkIn: lead.desired_check_in,
      checkOut: lead.desired_check_out,
      available: await propertyAvailable(owner, lead),
    },
    vacancy: await vacancyAnalysis(
      owner,
      lead.property_id,
      lead.desired_check_in,
      lead.desired_check_out,
      settings.max_vacancy_days,
    ),
    portalUrl: portalUrl(origin, lead.portal_token ?? ""),
  });

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    last_activity_at: now,
    asked_discount: result.asked_discount ?? lead.asked_discount ?? null,
  };

  if (result.decision === "escalate" || !result.reply.trim()) {
    patch.needs_attention = true;
    patch.attention_reason = result.reason || "Needs your attention.";
    patch.last_ai_action = "escalated";
    await supabase.from("leads").update(patch).eq("id", leadId);
    await logEvent({
      recordType: "lead",
      recordId: leadId,
      verb: "updated",
      detail: `AI escalated: ${patch.attention_reason}`,
      actor: "AI",
      ownerId: owner,
    });
  } else {
    const action = result.action === "answer" ? "sent" : result.action;
    patch.last_ai_action = action;
    patch.needs_attention = false;
    patch.attention_reason = null;
    if (lead.stage === "new") patch.stage = "contacted";

    if (settings.lead_autonomy === "auto") {
      await supabase.from("leads").update(patch).eq("id", leadId);
      await appendLeadMessage(owner, leadId, "out", result.reply, {
        aiGenerated: true,
      });
      await logEvent({
        recordType: "lead",
        recordId: leadId,
        verb: "sent",
        detail: `AI replied (${action})`,
        actor: "AI",
        ownerId: owner,
      });
    } else {
      // review / manual: stage the proposed reply for one-tap approval.
      patch.needs_attention = true;
      patch.attention_reason = "Reply ready for your approval.";
      patch.draft_body = result.reply;
      patch.draft_status = "drafted";
      await supabase.from("leads").update(patch).eq("id", leadId);
    }
  }

  revalidatePath("/");
  revalidatePath(`/leads/${leadId}`);
}

/* ---------- inbound (session-less: agent + email backup) ---------- */

// A tenant replied on FF (agent read it, or it arrived via forwarded email).
// Append it and let the AI take the next turn.
export async function ingestLeadReply(
  ownerId: string,
  externalId: string,
  body: string,
): Promise<boolean> {
  const { data: lead } = await supabase
    .from("leads")
    .select("id")
    .eq("owner_id", ownerId)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!lead) return false;
  await appendLeadMessage(ownerId, lead.id as string, "in", body, {
    aiGenerated: false,
    posted: true,
  });
  await advanceConversation(lead.id as string);
  return true;
}

/* ---------- operator controls (in-session) ---------- */

export async function sendOperatorMessage(
  leadId: string,
  body: string,
): Promise<{ ok: boolean; error?: string }> {
  const text = body.trim();
  if (!text) return { ok: false, error: "Write a message first." };
  const owner = await currentOwner();
  const { data: lead } = await supabase
    .from("leads")
    .select("id")
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };
  await appendLeadMessage(owner, leadId, "out", text, { aiGenerated: false });
  await supabase
    .from("leads")
    .update({
      needs_attention: false,
      attention_reason: null,
      draft_body: null,
      draft_status: "sent",
      last_ai_action: "sent",
    })
    .eq("owner_id", owner)
    .eq("id", leadId);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/");
  return { ok: true };
}

// Approve the AI's staged reply (review mode): turn the draft into a queued turn.
export async function approveQueuedReply(
  leadId: string,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const { data: lead } = await supabase
    .from("leads")
    .select("id, draft_body")
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  if (!lead?.draft_body) return { ok: false, error: "Nothing to approve." };
  return sendOperatorMessage(leadId, lead.draft_body as string);
}

export async function resolveAttention(leadId: string): Promise<void> {
  const owner = await currentOwner();
  await supabase
    .from("leads")
    .update({ needs_attention: false, attention_reason: null })
    .eq("owner_id", owner)
    .eq("id", leadId);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/");
}

/* ---------- outbox (FF browser agent) ---------- */

export interface OutboxItem {
  messageId: string;
  leadId: string;
  externalId: string | null;
  guestName: string | null;
  body: string;
}

// Queued outbound turns the agent still needs to post on FF.
export async function listOutbox(ownerId: string): Promise<OutboxItem[]> {
  const { data, error } = await supabase
    .from("lead_messages")
    .select("id, lead_id, body, leads!inner(external_id, guest_name)")
    .eq("owner_id", ownerId)
    .eq("direction", "out")
    .is("posted_at", null)
    .order("created_at", { ascending: true });
  if (error) {
    console.warn("listOutbox failed:", error.message);
    return [];
  }
  return (data ?? []).map((r) => {
    const lead = (r as unknown as {
      leads: { external_id: string | null; guest_name: string | null };
    }).leads;
    return {
      messageId: r.id as string,
      leadId: r.lead_id as string,
      externalId: lead?.external_id ?? null,
      guestName: lead?.guest_name ?? null,
      body: r.body as string,
    };
  });
}

export async function markMessagePosted(
  ownerId: string,
  messageId: string,
): Promise<void> {
  await supabase
    .from("lead_messages")
    .update({ posted_at: new Date().toISOString() })
    .eq("owner_id", ownerId)
    .eq("id", messageId);
}
