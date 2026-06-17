"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import { converseAI, type ConverseTurn } from "@/lib/converse-ai";
import { enrichLeadAI, scoreLeadAI } from "@/lib/lead-ai";
import { sendGmail } from "@/lib/gmail";
import { bodyToHtml } from "@/lib/email";
import {
  appOrigin,
  buildKB,
  buildPropertyFacts,
  floorPriceFor,
  loadOwnerSettings,
  loadProperty,
  matchPropertyByName,
  newToken,
  portalUrl,
  propertyAvailable,
  vacancyAnalysis,
} from "@/lib/lead-context";
import type { Lead, LeadMessage, LeadMessageDirection, LeadStage } from "@/lib/types";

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

// Send an outbound reply into the lead's Furnished Finder thread by emailing it
// from the owner's Gmail, threaded onto FF's notification (In-Reply-To + threadId)
// and addressed to FF's reply-to — FF posts it back to the traveler. Returns false
// (and logs) if the lead has no captured reply target yet.
async function postFfReply(
  ownerId: string,
  leadId: string,
  body: string,
): Promise<boolean> {
  const { data: lead } = await supabase
    .from("leads")
    .select(
      "ff_reply_to, ff_message_id, ff_subject, gmail_thread_id, reply_token",
    )
    .eq("id", leadId)
    .maybeSingle();
  const replyTo = lead?.ff_reply_to as string | null | undefined;
  if (!replyTo) {
    console.warn(`postFfReply: lead ${leadId} has no ff_reply_to; not sent`);
    return false;
  }
  const settings = await loadOwnerSettings(ownerId);
  const subj = (lead?.ff_subject as string | null) ?? "your inquiry";
  const subject = subj.toLowerCase().startsWith("re:") ? subj : `Re: ${subj}`;

  // A Traveler Message (ff_message_id present) is replied to IN the FF email thread.
  // A housing-request lead has no FF thread — we email the lead directly and set a
  // Reply-To token so their reply routes back into this conversation.
  const ffMessageId = (lead?.ff_message_id as string | null) ?? null;
  const isDirect = !ffMessageId;
  let directReplyTo: string | undefined;
  if (isDirect && lead?.reply_token) {
    const domain = settings.inbound_domain || process.env.PLATFORM_INBOUND_DOMAIN;
    if (domain) directReplyTo = `lr+${lead.reply_token}@${domain}`;
  }

  const res = await sendGmail(ownerId, {
    to: replyTo,
    subject,
    fromName: settings.from_name || settings.company_name || "Modernova",
    html: bodyToHtml(body, settings.company_name),
    inReplyTo: ffMessageId ?? undefined,
    references: ffMessageId ?? undefined,
    gmailThreadId: (lead?.gmail_thread_id as string | null) ?? undefined,
    replyTo: directReplyTo,
  });
  if (res.error) {
    console.warn("postFfReply send failed:", res.error);
    return false;
  }
  // Keep the owner's Gmail thread for this lead so future sends stay grouped.
  if (res.threadId && !lead?.gmail_thread_id) {
    await supabase
      .from("leads")
      .update({ gmail_thread_id: res.threadId })
      .eq("id", leadId);
  }
  return true;
}

// True when `body` equals the lead's most-recent inbound turn — used to dedup the
// agent re-reading the same latest message on every poll.
async function lastInboundMatches(
  leadId: string,
  body: string,
): Promise<boolean> {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ");
  const { data } = await supabase
    .from("lead_messages")
    .select("body")
    .eq("lead_id", leadId)
    .eq("direction", "in")
    .order("created_at", { ascending: false })
    .limit(1);
  const last = data?.[0]?.body as string | undefined;
  return last != null && norm(last) === norm(body);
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

  await logEvent({
    recordType: "lead",
    recordId: leadId,
    verb: "updated",
    detail: `AI scored ${score.tier}-tier${enrichment.profession ? ` · ${enrichment.profession}` : ""}`,
    actor: "AI",
    ownerId: owner,
  });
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
      // Send the reply into the FF thread via the owner's Gmail (no browser).
      const sent = await postFfReply(owner, leadId, result.reply);
      await appendLeadMessage(owner, leadId, "out", result.reply, {
        aiGenerated: true,
        posted: sent,
      });
      await logEvent({
        recordType: "lead",
        recordId: leadId,
        verb: "sent",
        detail: `AI replied (${action})${sent ? "" : " — send failed, will retry"}`,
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
      await logEvent({
        recordType: "lead",
        recordId: leadId,
        verb: "updated",
        detail: "AI drafted a reply for your approval",
        actor: "AI",
        ownerId: owner,
      });
    }
  }

  revalidatePath("/");
  revalidatePath(`/leads/${leadId}`);
}

/* ---------- inbound (session-less: agent + email backup) ---------- */

// A tenant replied on FF (agent read it, or it arrived via forwarded email).
// Append it and let the AI take the next turn.
export interface FfThreadMeta {
  ffReplyTo?: string | null;
  ffMessageId?: string | null;
  ffSubject?: string | null;
  gmailThreadId?: string | null;
}

export async function ingestLeadReply(
  ownerId: string,
  externalId: string,
  body: string,
  meta?: FfThreadMeta,
): Promise<boolean> {
  const { data: lead } = await supabase
    .from("leads")
    .select("id, auto_engage")
    .eq("owner_id", ownerId)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!lead) return false;
  const leadId = lead.id as string;
  // Keep the thread's reply target current (latest Message-ID / reply-to).
  if (meta) {
    const patch: Record<string, unknown> = {};
    if (meta.ffReplyTo != null) patch.ff_reply_to = meta.ffReplyTo;
    if (meta.ffMessageId != null) patch.ff_message_id = meta.ffMessageId;
    if (meta.ffSubject != null) patch.ff_subject = meta.ffSubject;
    if (meta.gmailThreadId != null) patch.gmail_thread_id = meta.gmailThreadId;
    if (Object.keys(patch).length)
      await supabase.from("leads").update(patch).eq("id", leadId);
  }
  if (await lastInboundMatches(leadId, body)) return true; // dedup re-deliveries
  await appendLeadMessage(ownerId, leadId, "in", body, {
    aiGenerated: false,
    posted: true,
  });
  // Only the AI-handled leads continue autonomously; imported/idle leads stay quiet.
  if (lead.auto_engage) await advanceConversation(leadId);
  return true;
}

// A direct-email lead (housing request) replied — their mail came to
// lr+<reply_token>@<inbound_domain> and was routed here by the inbound webhook.
// Append it and let the AI take the next turn.
export async function ingestLeadReplyByToken(
  token: string,
  body: string,
): Promise<boolean> {
  const { data: lead } = await supabase
    .from("leads")
    .select("id, owner_id, auto_engage")
    .eq("reply_token", token)
    .maybeSingle();
  if (!lead) return false;
  const leadId = lead.id as string;
  const owner = lead.owner_id as string;
  if (await lastInboundMatches(leadId, body)) return true; // dedup re-deliveries
  await appendLeadMessage(owner, leadId, "in", body, {
    aiGenerated: false,
    posted: true,
  });
  if (lead.auto_engage) await advanceConversation(leadId);
  return true;
}

/* ---------- FF inbox import (load-only) ---------- */

export interface ImportThread {
  externalId: string;
  guestName?: string | null;
  propertyTitle?: string | null;
  message?: string | null; // latest inbound message in the thread
  lastFromTenant?: boolean;
}

// Pull FF conversations into the pipeline as leads WITHOUT messaging them. New
// imports are load-only (auto_engage=false); the operator clicks Engage to hand a
// lead to the AI. Existing AI-handled leads (auto_engage=true) keep conversing.
export async function importFfThreads(
  ownerId: string,
  threads: ImportThread[],
): Promise<{ created: number; updated: number; skipped: number }> {
  let created = 0,
    updated = 0,
    skipped = 0;

  for (const t of threads) {
    if (!t.externalId) {
      skipped++;
      continue;
    }
    const { data: existing } = await supabase
      .from("leads")
      .select("id, auto_engage")
      .eq("owner_id", ownerId)
      .eq("external_id", t.externalId)
      .maybeSingle();

    if (existing) {
      const leadId = existing.id as string;
      if (t.message && !(await lastInboundMatches(leadId, t.message))) {
        await appendLeadMessage(ownerId, leadId, "in", t.message, {
          aiGenerated: false,
          posted: true,
        });
        if (existing.auto_engage) await advanceConversation(leadId);
        updated++;
      } else {
        skipped++;
      }
      continue;
    }

    // New import — load only, never auto-message.
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("leads")
      .insert({
        owner_id: ownerId,
        stage: (t.lastFromTenant ? "new" : "contacted") as LeadStage,
        source: "Furnished Finder",
        guest_name: t.guestName ?? null,
        inquiry_message: t.message ?? null,
        property_id: await matchPropertyByName(ownerId, t.propertyTitle ?? null),
        external_id: t.externalId,
        portal_token: newToken(),
        auto_engage: false,
        imported_at: now,
        last_activity_at: now,
      })
      .select("id")
      .single();
    if (error || !data) {
      skipped++;
      continue;
    }
    const leadId = data.id as string;
    await logEvent({
      recordType: "lead",
      recordId: leadId,
      verb: "created",
      detail: `Imported from Furnished Finder${t.guestName ? ` — ${t.guestName}` : ""}`,
      actor: "FF agent",
      ownerId,
    });
    if (t.message) {
      await appendLeadMessage(ownerId, leadId, "in", t.message, {
        aiGenerated: false,
        posted: true,
      });
    }
    await enrichAndScoreLead(leadId);
    created++;
  }

  revalidatePath("/");
  return { created, updated, skipped };
}

// Operator hands an imported/idle lead to the AI: enable autonomy and take a turn.
export async function engageLead(
  leadId: string,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const { data: lead } = await supabase
    .from("leads")
    .select("id")
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };
  await supabase
    .from("leads")
    .update({ auto_engage: true, needs_attention: false, attention_reason: null })
    .eq("owner_id", owner)
    .eq("id", leadId);
  await advanceConversation(leadId);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/");
  return { ok: true };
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
  const sent = await postFfReply(owner, leadId, text);
  await appendLeadMessage(owner, leadId, "out", text, {
    aiGenerated: false,
    posted: sent,
  });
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
