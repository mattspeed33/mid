"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import { converseAI, type ConverseTurn } from "@/lib/converse-ai";
import { enrichLeadAI, scoreLeadAI } from "@/lib/lead-ai";
import { sendGmail } from "@/lib/gmail";
import { bodyToHtml, deliverEmail } from "@/lib/email";
import { notifySlackInboundMessage } from "@/lib/slack-notify";
import { trustedOwner } from "@/lib/trusted-owner";
import {
  appOrigin,
  buildKB,
  buildPropertyFacts,
  floorPriceFor,
  leadForReservationId,
  loadOwnerSettings,
  loadProperty,
  newToken,
  portalUrl,
  propertyAvailable,
  vacancyAnalysis,
} from "@/lib/lead-context";
import { replyChannels } from "@/lib/lead-format";
import type {
  Lead,
  LeadMessage,
  LeadMessageDirection,
  LeadMessageKind,
  ReplyChannel,
} from "@/lib/types";

/* ---------- message storage ---------- */

// Append one turn to a lead's conversation. Inbound turns are timestamped on
// arrival (posted_at = now); outbound turns are stamped when the email actually
// sends (posted_at stays null only if the Gmail send failed). Unread is the inbox
// triage flag: an inbound turn lights it; any outbound turn (or note — the
// operator is clearly looking) clears it. Notes carry kind='note' and never send.
export async function appendLeadMessage(
  ownerId: string,
  leadId: string,
  direction: LeadMessageDirection,
  body: string,
  opts?: {
    aiGenerated?: boolean;
    posted?: boolean;
    kind?: LeadMessageKind;
    channel?: ReplyChannel | null;
    // Suppress the Slack card for this turn. Used for a brand-new lead's very
    // first inbound message, which the "new lead" card already carries — without
    // this the operator gets two near-identical cards back to back.
    notify?: boolean;
  },
): Promise<string | null> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("lead_messages")
    .insert({
      owner_id: ownerId,
      lead_id: leadId,
      direction,
      kind: opts?.kind ?? "message",
      body,
      ai_generated: opts?.aiGenerated ?? direction === "out",
      posted_at: opts?.posted || direction === "in" ? now : null,
      // Only stamp what we know. Leaving it off keeps the column default rather
      // than asserting a channel a failed send never actually used.
      ...(opts?.channel ? { channel: opts.channel } : {}),
    })
    .select("id")
    .single();
  if (error) {
    console.warn("appendLeadMessage failed:", error.message);
    return null;
  }
  // Inbound turns light the inbox triage flag and stamp last_inbound_at (the
  // engagement source of truth). Outbound turns leave last_inbound_at untouched.
  const leadPatch: Record<string, unknown> = {
    last_activity_at: now,
    unread: direction === "in",
  };
  if (direction === "in") {
    leadPatch.last_inbound_at = now;
    // A guest writing back is proof the lead is live, so un-archive it. The
    // daily cron archives on inactivity alone (autoArchiveStaleLeads), and
    // archived leads are filtered out of the inbox and its unread badge — so
    // without this, a reply to an auto-archived lead lights nothing and is
    // never seen. Same failure that hid a booking request.
    leadPatch.archived = false;
    leadPatch.archived_at = null;
  }
  await supabase.from("leads").update(leadPatch).eq("id", leadId);

  // Slack, for a guest actually writing in. This is the right hook precisely
  // because it sits after the lastInboundMatches() dedup in both ingest paths —
  // hooking the routes instead would re-post on every webhook re-delivery.
  // Notes are direction "out", so the direction check already excludes them.
  if (direction === "in" && opts?.notify !== false) {
    await notifySlackInboundMessage(ownerId, leadId, body);
  }
  return data.id as string;
}

// Log an internal note on a lead's conversation — operator-only, never delivered.
export async function addLeadNote(
  leadId: string,
  body: string,
): Promise<{ ok: boolean; error?: string }> {
  const text = body.trim();
  if (!text) return { ok: false, error: "Write a note first." };
  const owner = await currentOwner();
  const { data: lead } = await supabase
    .from("leads")
    .select("id")
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };
  await appendLeadMessage(owner, leadId, "out", text, {
    aiGenerated: false,
    posted: true,
    kind: "note",
  });
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/inbox");
  return { ok: true };
}

// Deliver an outbound reply to a lead — the single send path for all three
// lenses (pipeline, inbox, reservation). Returns which channel it actually went
// out on so the caller can stamp the message row; `channel: null` means nothing
// was sent.
//
// `channel` is the operator's explicit pick from the composer. When it's absent
// (the AI engine, the unsent-outbox retry) or names a target this lead doesn't
// have, we fall back to the lead's default — Furnished Finder when it has a
// relay address, otherwise the guest's own inbox.
//
// Two deliveries, keyed by where the message is going:
//   1. Furnished Finder relay. With a message id to reply to, that's an IN-thread
//      plain-text send from the owner's Gmail (FF relays it; HTML gets mangled).
//      Without one — a housing-request lead — it's an ordinary send to the relay.
//   2. The guest's own email: the shared router (Gmail-primary, Resend fallback)
//      with a token reply-to so their reply routes back, and an audit row.
async function deliverLeadReply(
  ownerId: string,
  leadId: string,
  body: string,
  channel?: ReplyChannel,
): Promise<{ ok: boolean; channel: ReplyChannel | null }> {
  const { data: lead } = await supabase
    .from("leads")
    .select(
      "ff_reply_to, ff_message_id, ff_subject, gmail_thread_id, reply_token, guest_email, subject, reservation_id, last_inbound_at",
    )
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, channel: null };
  const settings = await loadOwnerSettings(ownerId);
  const subjRaw =
    (lead.subject as string | null) ??
    (lead.ff_subject as string | null) ??
    "your inquiry";
  // "Re:" only when there's something to reply to. Threads we open ourselves —
  // a reservation's first message, an inbox compose-new — have no inbound turn
  // yet, and leading with "Re:" on a cold email reads as a spam trick.
  const isReply = !!lead.last_inbound_at;
  const subject =
    !isReply || subjRaw.toLowerCase().startsWith("re:")
      ? subjRaw
      : `Re: ${subjRaw}`;
  const ffMessageId = (lead.ff_message_id as string | null) ?? null;

  // reservation_id is part of the ordering: a booked guest defaults to their own
  // inbox, an open inquiry to the Furnished Finder relay. Same function the
  // composer used, so the channel the operator saw preselected is the one that
  // sends when they don't override it.
  const available = replyChannels(
    lead as Pick<Lead, "ff_reply_to" | "guest_email" | "reservation_id">,
  );
  const chosen = available.find((c) => c.id === channel) ?? available[0];
  if (!chosen) {
    console.warn(`deliverLeadReply: lead ${leadId} has no reply target; not sent`);
    return { ok: false, channel: null };
  }

  // Case 1 — in-thread on the Furnished Finder relay.
  if (chosen.id === "furnished_finder" && ffMessageId) {
    const res = await sendGmail(ownerId, {
      to: chosen.to,
      subject,
      fromName: settings.from_name || settings.company_name || "Modernova",
      text: body,
      inReplyTo: ffMessageId,
      references: ffMessageId,
      gmailThreadId: (lead.gmail_thread_id as string | null) ?? undefined,
    });
    if (res.error) {
      console.warn("deliverLeadReply (FF) send failed:", res.error);
      return { ok: false, channel: null };
    }
    if (res.threadId && !lead.gmail_thread_id) {
      await supabase
        .from("leads")
        .update({ gmail_thread_id: res.threadId })
        .eq("id", leadId);
    }
    return { ok: true, channel: "furnished_finder" };
  }

  // Case 2 — the guest's own inbox, or an FF relay with no thread to reply into.
  const to = chosen.to;
  let token = (lead.reply_token as string | null) ?? null;
  if (!token) {
    token = newToken();
    await supabase.from("leads").update({ reply_token: token }).eq("id", leadId);
  }
  const res = await deliverEmail(ownerId, {
    to,
    subject,
    html: bodyToHtml(body, settings.company_name),
    settings,
    replyToToken: token,
    gmailThreadId: (lead.gmail_thread_id as string | null) ?? null,
  });
  await supabase.from("email_sends").insert({
    owner_id: ownerId,
    lead_id: leadId,
    reservation_id: (lead.reservation_id as string | null) ?? null,
    to_email: to,
    subject,
    body,
    status: res.error ? "failed" : "sent",
    provider_id: res.id,
    error: res.error,
  });
  if (res.error) {
    console.warn("deliverLeadReply (direct) send failed:", res.error);
    return { ok: false, channel: null };
  }
  if (
    res.via === "gmail" &&
    res.gmailThreadId &&
    res.gmailThreadId !== lead.gmail_thread_id
  ) {
    await supabase
      .from("leads")
      .update({ gmail_thread_id: res.gmailThreadId })
      .eq("id", leadId);
  }
  return { ok: true, channel: chosen.id };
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
export async function advanceConversation(
  leadId: string,
  opts?: { forceDraft?: boolean },
): Promise<void> {
  const { data: leadRow } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .maybeSingle();
  if (!leadRow) return;
  const lead = leadRow as Lead;
  const owner = lead.owner_id;

  const settings = await loadOwnerSettings(owner);

  // Autonomy gates, checked before the (paid) model call:
  // - paused lead → the operator is driving this one, the AI stays out.
  // - Off / "manual" mode → the AI only scores (at capture); it never drafts or
  //   sends. The conversation surfaces in the Replies queue for the operator.
  if (!lead.auto_engage) return;
  if (settings.lead_autonomy === "manual") return;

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

    // Autopilot sends; Review (and a forced-draft first cold touch) stages it.
    // "manual" already returned above, so the else branch is review/force-draft.
    const shouldSend =
      settings.lead_autonomy === "auto" && !opts?.forceDraft;
    if (shouldSend) {
      await supabase.from("leads").update(patch).eq("id", leadId);
      // Send the reply into the FF thread via the owner's Gmail (no browser).
      const sent = await deliverLeadReply(owner, leadId, result.reply);
      await appendLeadMessage(owner, leadId, "out", result.reply, {
        aiGenerated: true,
        posted: sent.ok,
        channel: sent.channel,
      });
      await logEvent({
        recordType: "lead",
        recordId: leadId,
        verb: "sent",
        detail: `AI replied (${action})${sent.ok ? "" : " — send failed, will retry"}`,
        actor: "AI",
        ownerId: owner,
      });
    } else {
      // Review (or a forced-draft first cold touch): stage for one-tap approval.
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
  ffThreadUrl?: string | null;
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
    .select("id")
    .eq("owner_id", ownerId)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!lead) return false;
  return ingestLeadReplyToLead(ownerId, lead.id as string, body, meta);
}

// Append an inbound turn to a known lead and let the AI take the next turn. Shared
// by the external_id path (ingestLeadReply) and the guest+property fallback in the
// Gmail/forward ingest, which resolves the lead a different way.
export async function ingestLeadReplyToLead(
  ownerId: string,
  leadId: string,
  body: string,
  meta?: FfThreadMeta,
): Promise<boolean> {
  const { data: lead } = await supabase
    .from("leads")
    .select("auto_engage")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return false;
  // Keep the thread's reply target current (latest Message-ID / reply-to).
  if (meta) {
    const patch: Record<string, unknown> = {};
    if (meta.ffReplyTo != null) patch.ff_reply_to = meta.ffReplyTo;
    if (meta.ffMessageId != null) patch.ff_message_id = meta.ffMessageId;
    if (meta.ffSubject != null) patch.ff_subject = meta.ffSubject;
    if (meta.ffThreadUrl != null) patch.ff_thread_url = meta.ffThreadUrl;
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

// Fallback thread match for when the FF thread URL drifts between notifications:
// the single open (non-archived) lead for this owner with the same guest name on
// the same property. Requires both a property and a name, and exactly one match,
// so it never merges two distinct travelers. Returns the lead id or null.
export async function findOpenLeadByGuest(
  ownerId: string,
  guestName: string | null,
  propertyId: string | null,
): Promise<string | null> {
  const name = guestName?.trim().toLowerCase();
  if (!name || !propertyId) return null;
  const { data } = await supabase
    .from("leads")
    .select("id, guest_name, archived")
    .eq("owner_id", ownerId)
    .eq("property_id", propertyId);
  const matches = (data ?? []).filter(
    (r) =>
      !r.archived && (r.guest_name as string | null)?.trim().toLowerCase() === name,
  );
  return matches.length === 1 ? (matches[0].id as string) : null;
}

// Re-attempt outbound replies that never sent (posted_at is null). Called by the
// ff-sync cron so a transient Gmail failure doesn't permanently strand a reply.
// Bounded per run; the lead_messages_outbox_idx makes the scan cheap.
export async function retryUnsentReplies(owner: string): Promise<number> {
  const { data } = await supabase
    .from("lead_messages")
    .select("id, lead_id, body, channel")
    .eq("owner_id", owner)
    .eq("direction", "out")
    .is("posted_at", null)
    .order("created_at", { ascending: true })
    .limit(25);
  let sent = 0;
  for (const m of data ?? []) {
    // Retry on the channel it was written for. Rows predating the channel picker
    // carry a legacy value that isn't a ReplyChannel; those fall back to the
    // lead's default inside deliverLeadReply.
    const res = await deliverLeadReply(
      owner,
      m.lead_id as string,
      m.body as string,
      m.channel as ReplyChannel,
    );
    if (res.ok) {
      await supabase
        .from("lead_messages")
        .update({ posted_at: new Date().toISOString(), channel: res.channel })
        .eq("id", m.id as string);
      sent++;
    }
  }
  return sent;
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

// Operator hands an imported/idle lead to the AI: enable autonomy and take a turn.
export async function engageLead(
  leadId: string,
  ownerId?: string,
): Promise<{ ok: boolean; error?: string }> {
  // The ownerId param, not owner-from-the-lead-row: this is an authorization
  // decision, and deriving the owner from the row would let any signed-in user
  // resume the AI on any lead by guessing an id.
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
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

// Operator takes the wheel on one lead: pause the AI (it won't draft or send on
// this lead) and clear any pending draft/attention. engageLead is the inverse.
export async function pauseLead(
  leadId: string,
  ownerId?: string,
): Promise<{ ok: boolean; error?: string }> {
  // See engageLead: authorization, so the owner must be vouched for, not read
  // off the record being acted on.
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
  const { data: lead } = await supabase
    .from("leads")
    .select("id")
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };
  await supabase
    .from("leads")
    .update({
      auto_engage: false,
      needs_attention: false,
      attention_reason: null,
      draft_status: "none",
    })
    .eq("owner_id", owner)
    .eq("id", leadId);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/");
  return { ok: true };
}

/* ---------- operator controls (in-session) ---------- */

export async function sendOperatorMessage(
  leadId: string,
  body: string,
  channel?: ReplyChannel,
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
  const sent = await deliverLeadReply(owner, leadId, text, channel);
  await appendLeadMessage(owner, leadId, "out", text, {
    aiGenerated: false,
    posted: sent.ok,
    channel: sent.channel ?? channel ?? null,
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

/* ---------- the reservation lens ---------- */

// Load the booking's thread for the reservation Messages tab. Read-only on
// purpose: opening a reservation must not mint a lead, or every booking you
// glance at would show up in the inbox as an empty conversation. The row is
// created on the first actual send instead (see sendReservationMessage).
export async function getConversationForReservation(
  reservationId: string,
): Promise<{ lead: Lead | null; messages: LeadMessage[] }> {
  try {
    const owner = await currentOwner();
    const { data } = await supabase
      .from("leads")
      .select("*")
      .eq("owner_id", owner)
      .eq("reservation_id", reservationId)
      .order("created_at", { ascending: true });
    const leads = (data ?? []) as Lead[];
    const lead = leads[0] ?? null;
    if (!lead) return { lead: null, messages: [] };

    // Read across every thread on this booking, not just the primary. Send paths
    // now converge on one lead, but sends made before they did left messages in
    // forked threads — and a message the guest definitely received should never
    // be invisible here. Replies still go to the primary, so the split heals.
    const { data: rows } = await supabase
      .from("lead_messages")
      .select("*")
      .eq("owner_id", owner)
      .in(
        "lead_id",
        leads.map((l) => l.id),
      )
      .order("created_at", { ascending: true });
    return { lead, messages: (rows ?? []) as LeadMessage[] };
  } catch {
    return { lead: null, messages: [] };
  }
}


// Send from the reservation Messages tab. Everything past resolving the thread is
// the same path the inbox uses, so a message sent here is indistinguishable from
// one sent there.
export async function sendReservationMessage(
  reservationId: string,
  body: string,
  channel?: ReplyChannel,
): Promise<{ ok: boolean; error?: string }> {
  if (!body.trim()) return { ok: false, error: "Write a message first." };
  const owner = await currentOwner();
  const lead = await leadForReservationId(owner, reservationId);
  if (!lead) return { ok: false, error: "Couldn't open this conversation." };
  const res = await sendOperatorMessage(lead.id, body, channel);
  revalidatePath(`/reservations/${reservationId}`);
  return res;
}

// Internal note from the reservation Messages tab.
export async function addReservationNote(
  reservationId: string,
  body: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!body.trim()) return { ok: false, error: "Write a note first." };
  const owner = await currentOwner();
  const lead = await leadForReservationId(owner, reservationId);
  if (!lead) return { ok: false, error: "Couldn't open this conversation." };
  const res = await addLeadNote(lead.id, body);
  revalidatePath(`/reservations/${reservationId}`);
  return res;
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
