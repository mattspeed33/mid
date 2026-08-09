"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import { createReservation } from "@/actions/reservations";
import {
  appendLeadMessage,
  advanceConversation,
  enrichAndScoreLead,
  findOpenLeadByGuest,
  ingestLeadReplyToLead,
  sendOperatorMessage,
} from "@/actions/conversation";
import { draftResponseAI, extractFfEmailAI, extractFfLeadAI } from "@/lib/lead-ai";
import { SAMPLE_CONTEXT } from "@/lib/email-vars";
import {
  ffConversationKey,
  ffThreadUrl,
  parseFurnishedFinderEmail,
} from "@/lib/ff-parse";
import {
  appOrigin,
  leadForReservationId,
  loadOwnerSettings,
  loadProperty,
  matchPropertyByName,
  newToken,
  normalizeExternalId,
  portalUrl,
} from "@/lib/lead-context";
import { notifyOwner } from "@/lib/notify";
import { notifySlackNewLead } from "@/lib/slack-notify";
import type { GmailMessage } from "@/lib/gmail";
import { WON_STAGES, isWonStage } from "@/lib/types";
import type { Lead, LeadIngestPayload, LeadStage } from "@/lib/types";

/* ---------- reads ---------- */

export async function listLeads(opts?: {
  stage?: LeadStage;
  archived?: boolean;
  // Trailing activity window in days; leads quiet longer than this drop out of the
  // default board (won stages are always kept). null disables the filter (show all).
  windowDays?: number | null;
}): Promise<Lead[]> {
  try {
    const owner = await currentOwner();
    let q = supabase
      .from("leads")
      .select("*")
      .eq("owner_id", owner)
      .order("last_activity_at", { ascending: false });
    if (opts?.stage) q = q.eq("stage", opts.stage);
    const { data, error } = await q;
    if (error) {
      console.warn("listLeads skipped:", error.message);
      return [];
    }
    // Filter archived in JS so the board keeps working before the archive column
    // migration is applied (archived is undefined → treated as not archived).
    const want = opts?.archived ?? false;
    let rows = (data ?? []).filter((l) => !!l.archived === want) as Lead[];
    // Trailing-window snapshot: keep only recently-active leads, but always keep
    // won stages (live business never ages out). Skipped for the archived view.
    const windowDays = opts?.windowDays === undefined ? 14 : opts.windowDays;
    if (!want && windowDays != null) {
      const cutoff = Date.now() - windowDays * 86_400_000;
      rows = rows.filter(
        (l) =>
          isWonStage(l.stage) ||
          new Date(l.last_activity_at).getTime() >= cutoff,
      );
    }
    return rows;
  } catch (err) {
    console.warn("listLeads failed:", err);
    return [];
  }
}

// Sweep stale leads off the board. A lead that's gone quiet past the window and
// isn't a won stage (lease in progress / active tenant) gets archived — moved to
// the Archived view, not deleted. Runs from the daily ff-sync cron, per owner.
export async function autoArchiveStaleLeads(
  owner: string,
  windowDays = 14,
): Promise<number> {
  const cutoff = new Date(Date.now() - windowDays * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("leads")
    .update({ archived: true, archived_at: new Date().toISOString() })
    .eq("owner_id", owner)
    .eq("archived", false)
    .not("stage", "in", `(${WON_STAGES.join(",")})`)
    .lt("last_activity_at", cutoff)
    .select("id");
  if (error) {
    console.warn("autoArchiveStaleLeads failed:", error.message);
    return 0;
  }
  const ids = (data ?? []).map((r) => r.id as string);
  for (const id of ids) {
    await logEvent({
      recordType: "lead",
      recordId: id,
      verb: "updated",
      detail: `Auto-archived (>${windowDays}d quiet)`,
      ownerId: owner,
    });
  }
  return ids.length;
}

export async function listArchivedLeads(): Promise<Lead[]> {
  return listLeads({ archived: true });
}

// Set a lead aside (or restore it). Archived leads drop out of the pipeline board.
export async function setLeadArchived(
  id: string,
  archived: boolean,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("leads")
    .update({
      archived,
      archived_at: archived ? new Date().toISOString() : null,
      last_activity_at: new Date().toISOString(),
    })
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent({
    recordType: "lead",
    recordId: id,
    verb: "updated",
    detail: archived ? "Archived" : "Unarchived",
    ownerId: owner,
  });
  revalidatePath("/");
  revalidatePath(`/leads/${id}`);
}

// Correct the address a lead's replies go to.
//
// Until this existed the email was read-only everywhere except a reservation,
// so a lead that arrived with a typo'd or dead address could never be reached —
// and there was nothing to edit at all before the lead was booked.
//
// Mirrors updateReservation's sync in the other direction: the guest's email is
// stored on both rows, so whichever one the operator edits has to push to the
// other or they drift apart again, which is the bug this pairs with.
export async function updateLeadEmail(
  id: string,
  email: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const trimmed = email?.trim() || null;
  // Deliberately permissive — just enough to catch a fat-fingered address, not
  // a full RFC validator that rejects real mail.
  if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))
    return { ok: false, error: "That doesn't look like an email address." };

  const { data: lead } = await supabase
    .from("leads")
    .select("id, reservation_id")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };

  const { error } = await supabase
    .from("leads")
    .update({ guest_email: trimmed })
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) return { ok: false, error: error.message };

  if (lead.reservation_id) {
    const { error: resErr } = await supabase
      .from("reservations")
      .update({ guest_email: trimmed })
      .eq("owner_id", owner)
      .eq("id", lead.reservation_id as string);
    if (resErr) console.warn("guest_email reservation sync failed:", resErr.message);
  }

  await logEvent({
    recordType: "lead",
    recordId: id,
    verb: "updated",
    field: "guest_email",
    detail: trimmed ? `Email set to ${trimmed}` : "Email cleared",
    ownerId: owner,
  });
  revalidatePath(`/leads/${id}`);
  revalidatePath("/inbox");
  if (lead.reservation_id) revalidatePath(`/reservations/${lead.reservation_id}`);
  return { ok: true };
}

/* ---------- conversation editing (inbox lens) ---------- */

// Edit the conversation-level fields the inbox reading pane exposes (guest, subject,
// channel/source, linked property/reservation, archive). The lead analog of the old
// updateThread — messaging itself lives in conversation.ts.
export async function updateLeadConversation(
  id: string,
  patch: Partial<
    Pick<
      Lead,
      | "guest_name"
      | "guest_email"
      | "subject"
      | "property_id"
      | "reservation_id"
      | "source"
      | "archived"
    >
  >,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("leads")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
  revalidatePath(`/leads/${id}`);
}

// Start a brand-new conversation (the inbox "New email" flow): create a lead the
// operator owns, then send the first message through the unified send path. Returns
// the lead id so the UI can open it. Held off the AI (auto_engage false) — this is
// the operator reaching out, not an inbound inquiry.
export async function startLeadConversation(input: {
  guestEmail: string;
  guestName?: string | null;
  reservationId?: string | null;
  propertyId?: string | null;
  source?: Lead["source"] | null;
  subject: string;
  body: string;
}): Promise<{ ok: boolean; leadId?: string; error?: string }> {
  if (!input.guestEmail.trim()) return { ok: false, error: "Add a recipient email." };
  const owner = await currentOwner();
  const now = new Date().toISOString();

  // A booking already has a conversation — join it rather than opening a second
  // one. Forking here is how "Send lease" used to vanish: the new lead held the
  // message, while the reservation's Messages tab (and the inbox row the operator
  // was watching) kept showing the original thread.
  if (input.reservationId) {
    const existing = await leadForReservationId(owner, input.reservationId);
    if (existing) {
      // Only title an untitled thread. Overwriting would retitle every later
      // reply, since the subject line is read off the lead.
      if (!existing.subject && input.subject) {
        await supabase
          .from("leads")
          .update({ subject: input.subject })
          .eq("owner_id", owner)
          .eq("id", existing.id);
      }
      const sent = await sendOperatorMessage(existing.id, input.body);
      revalidatePath("/inbox");
      revalidatePath(`/reservations/${input.reservationId}`);
      return sent.ok
        ? { ok: true, leadId: existing.id }
        : { ok: false, leadId: existing.id, error: sent.error };
    }
  }

  const { data, error } = await supabase
    .from("leads")
    .insert({
      owner_id: owner,
      stage: "contacted",
      source: input.source ?? "Direct",
      guest_email: input.guestEmail.trim(),
      guest_name: input.guestName ?? null,
      subject: input.subject || null,
      reservation_id: input.reservationId ?? null,
      property_id: input.propertyId ?? null,
      reply_token: newToken(),
      auto_engage: false,
      last_activity_at: now,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };
  const leadId = data.id as string;
  const res = await sendOperatorMessage(leadId, input.body);
  revalidatePath("/inbox");
  return res.ok
    ? { ok: true, leadId }
    : { ok: false, leadId, error: res.error };
}

// Permanently delete a conversation (the inbox "Delete" action) — cascades its
// messages. Archiving is the softer default; this is the explicit destroy path.
export async function deleteLead(id: string): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("leads")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
  revalidatePath("/");
}

export async function getLead(id: string): Promise<Lead | null> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("leads")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Lead) ?? null;
}

/* ---------- pipeline movement ---------- */

export async function moveLeadStage(
  id: string,
  stage: LeadStage,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("leads")
    .update({ stage, last_activity_at: new Date().toISOString() })
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent({
    recordType: "lead",
    recordId: id,
    verb: "updated",
    field: "stage",
    detail: `Moved to ${stage}`,
    ownerId: owner,
  });
  revalidatePath("/");
  revalidatePath(`/leads/${id}`);
}

/* ---------- capture (session-less, called by the FF agent ingest route) ---------- */

async function createLeadFromAgent(
  ownerId: string,
  payload: LeadIngestPayload,
  // engage:false = create + score but pause the AI (imported backlog).
  // cold:true = this is an unsolicited first outreach (housing request), so the
  // "auto-send first outreach" setting can downgrade an Autopilot send to a draft.
  opts?: { engage?: boolean; cold?: boolean },
): Promise<{ leadId: string; portalUrl: string }> {
  const token = newToken();
  const now = new Date().toISOString();
  const row = {
    owner_id: ownerId,
    stage: "new" as LeadStage,
    source: payload.source ?? "Furnished Finder",
    guest_name: payload.guestName ?? null,
    guest_email: payload.guestEmail ?? null,
    guest_phone: payload.phone ?? null,
    inquiry_message: payload.message ?? null,
    desired_check_in: payload.desiredCheckIn ?? null,
    desired_check_out: payload.desiredCheckOut ?? null,
    property_id: payload.propertyId ?? null,
    external_id: payload.externalId ?? null,
    ff_thread_url: payload.ffThreadUrl ?? null,
    auto_engage: opts?.engage !== false,
    ff_reply_to: payload.ffReplyTo ?? null,
    ff_message_id: payload.ffMessageId ?? null,
    ff_subject: payload.ffSubject ?? null,
    gmail_thread_id: payload.gmailThreadId ?? null,
    reply_token: payload.replyToken ?? null,
    raw_email: payload.rawEmail ?? null,
    needs_review: payload.needsReview ?? false,
    portal_token: token,
    last_activity_at: now,
  };

  const origin = await appOrigin();

  // Dedup by (owner, external_id): re-deliveries of the same FF notification
  // shouldn't create duplicate leads. Done in code because the unique index is
  // partial (external_id is not null), which ON CONFLICT can't target.
  if (payload.externalId) {
    const { data: existing } = await supabase
      .from("leads")
      .select("id, portal_token")
      .eq("owner_id", ownerId)
      .eq("external_id", payload.externalId)
      .maybeSingle();
    if (existing) {
      return {
        leadId: existing.id as string,
        portalUrl: portalUrl(origin, (existing.portal_token as string) ?? token),
      };
    }
  }

  const { data, error } = await supabase
    .from("leads")
    .insert(row)
    .select("id, portal_token")
    .single();
  if (error) throw new Error(error.message);

  const leadId = data.id as string;
  const tok = (data.portal_token as string) ?? token;

  await logEvent({
    recordType: "lead",
    recordId: leadId,
    verb: "created",
    detail: `New ${row.source} lead${row.guest_name ? ` — ${row.guest_name}` : ""}`,
    actor: "FF agent",
    ownerId,
  });

  // Record the inquiry as the first inbound turn, enrich+score, then let the AI
  // take the first turn autonomously.
  if (payload.message) {
    await appendLeadMessage(ownerId, leadId, "in", payload.message, {
      aiGenerated: false,
      posted: true,
      // The "new lead" card below already carries this inquiry — without this
      // a new lead posts two near-identical Slack cards back to back.
      notify: false,
    });
  }
  await enrichAndScoreLead(leadId);

  // First-turn disposition (one place). Hold for the operator when paused, in Off
  // mode, or when we have no way to reach the guest; otherwise let the AI take the
  // turn — which itself sends (Autopilot) or drafts (Review). A cold first touch
  // under Autopilot is downgraded to a draft when "auto-send first outreach" is off.
  const settings = await loadOwnerSettings(ownerId);
  const reachable = !!(row.ff_reply_to || row.guest_email);
  const hold =
    opts?.engage === false ||
    settings.lead_autonomy === "manual" ||
    !reachable;
  if (hold) {
    await supabase
      .from("leads")
      .update({
        needs_attention: true,
        attention_reason: "New lead — review and reach out.",
      })
      .eq("id", leadId);
  } else {
    const forceDraft =
      !!opts?.cold &&
      settings.lead_autonomy === "auto" &&
      settings.auto_outreach === false;
    await advanceConversation(leadId, { forceDraft });
  }

  // Notify the owner a new lead landed (unless muted, e.g. in full-auto mode).
  if (settings.notify_new_leads !== false) {
    const propName = row.property_id
      ? (await loadProperty(ownerId, row.property_id))?.name ?? null
      : null;
    const dates = row.desired_check_in
      ? `${row.desired_check_in} → ${row.desired_check_out ?? "?"}`
      : null;
    const text = [
      `New lead from ${row.guest_name || "a guest"} via ${row.source}.`,
      "",
      propName ? `Property: ${propName}` : null,
      dates ? `Dates: ${dates}` : null,
      row.inquiry_message ? `\n"${row.inquiry_message.slice(0, 300)}"` : null,
      "",
      `Review the lead:\n${origin}/leads/${leadId}`,
    ]
      .filter((l) => l !== null)
      .join("\n");
    await notifyOwner(
      ownerId,
      settings,
      `New lead — ${row.guest_name || "guest"}`,
      text,
      leadId,
    );
    await notifySlackNewLead(ownerId, leadId);
  }

  return { leadId, portalUrl: portalUrl(origin, tok) };
}

/* ---------- portal (session-less, token-scoped) ---------- */

export async function getPortalLead(
  token: string,
): Promise<{ guest_name: string | null } | null> {
  const { data } = await supabase
    .from("leads")
    .select("guest_name")
    .eq("portal_token", token)
    .maybeSingle();
  if (!data) return null;
  return { guest_name: (data.guest_name as string) ?? null };
}

export async function markPortalOpened(token: string): Promise<void> {
  const { data: lead } = await supabase
    .from("leads")
    .select("id, owner_id, stage, portal_opened_at")
    .eq("portal_token", token)
    .maybeSingle();
  if (!lead) return;
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    last_activity_at: now,
    portal_opened_at: lead.portal_opened_at ?? now,
  };
  if (lead.stage === "new" || lead.stage === "contacted")
    patch.stage = "portal_opened";
  await supabase.from("leads").update(patch).eq("id", lead.id);
  if (!lead.portal_opened_at) {
    await logEvent({
      recordType: "lead",
      recordId: lead.id as string,
      verb: "updated",
      detail: "Tenant opened the portal",
      actor: "Tenant",
      ownerId: lead.owner_id as string,
    });
  }
  revalidatePath("/");
}

/* ---------- convert (operator) ---------- */

export async function convertLeadToReservation(
  id: string,
): Promise<{ ok: boolean; reservationId?: string; error?: string }> {
  const owner = await currentOwner();
  const lead = await getLead(id);
  if (!lead) return { ok: false, error: "Lead not found." };
  // Without this the action creates a second reservation when called twice —
  // the UI hides the button once converted, but the action is reachable by
  // direct POST. approveBookingRequest() guards the same way.
  if (lead.reservation_id)
    return { ok: false, error: "This lead already has a reservation." };
  if (!lead.property_id)
    return { ok: false, error: "Assign a property to this lead first." };
  if (!lead.desired_check_in || !lead.desired_check_out)
    return { ok: false, error: "Set the desired dates on this lead first." };

  const res = await createReservation({
    propertyId: lead.property_id,
    checkIn: lead.desired_check_in,
    checkOut: lead.desired_check_out,
    guestName: lead.guest_name,
  });
  if (!res.ok) {
    return {
      ok: false,
      error: `Those dates conflict with an existing booking (free on ${res.conflict.next_free}).`,
    };
  }

  if (lead.guest_email) {
    await supabase
      .from("reservations")
      .update({ guest_email: lead.guest_email })
      .eq("owner_id", owner)
      .eq("id", res.reservation.id);
  }
  await supabase
    .from("leads")
    .update({
      reservation_id: res.reservation.id,
      stage: "signed",
      // Clear the attention flag too: whatever was waiting on you (a booking
      // request, an escalation) is resolved by the booking existing.
      needs_attention: false,
      attention_reason: null,
      last_ai_action: null,
      last_activity_at: new Date().toISOString(),
    })
    .eq("owner_id", owner)
    .eq("id", id);

  // Any pending request for this lead is now moot — settle it so it leaves the
  // queue instead of offering an Approve that would double-book.
  await supabase
    .from("booking_requests")
    .update({
      status: "approved",
      reservation_id: res.reservation.id,
      decided_at: new Date().toISOString(),
    })
    .eq("owner_id", owner)
    .eq("lead_id", id)
    .eq("status", "pending");

  await logEvent({
    recordType: "lead",
    recordId: id,
    verb: "linked",
    detail: "Converted to a reservation",
    ownerId: owner,
  });

  revalidatePath("/");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/requests");
  revalidatePath("/", "layout");
  return { ok: true, reservationId: res.reservation.id };
}

/* ---------- knowledge-base preview (settings) ---------- */

// Preview the AI's first response against sample data, using the (possibly
// unsaved) voice + sign-off the operator is editing in Settings.
export async function previewFirstResponse(
  voiceSample: string | null,
  signoff: string | null,
): Promise<{ subject: string; body: string }> {
  await currentOwner(); // auth gate
  return draftResponseAI(
    {
      guestName: SAMPLE_CONTEXT.guest_name,
      message:
        "Hi! I'm a travel nurse starting a 13-week assignment nearby and need a furnished place for about 3 months. Is it available and does it allow a small dog?",
      enrichment: null,
      voiceSample,
      signoff,
      portalUrl: SAMPLE_CONTEXT.lease_link,
    },
    SAMPLE_CONTEXT,
  );
}

/* ---------- FF email-forward capture (resend-inbound webhook) ---------- */

// The per-owner address operators forward Furnished Finder notifications to.
export async function getLeadIngestAddress(): Promise<string | null> {
  const domain = process.env.PLATFORM_INBOUND_DOMAIN;
  if (!domain) return null;
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("settings")
      .select("lead_ingest_token")
      .eq("owner_id", owner)
      .maybeSingle();
    if (error) return null;
    let token = (data?.lead_ingest_token as string | null) ?? null;
    if (!token) {
      token = newToken();
      const { error: upErr } = await supabase
        .from("settings")
        .upsert(
          { owner_id: owner, lead_ingest_token: token },
          { onConflict: "owner_id" },
        );
      if (upErr) return null;
    }
    return `leads+${token}@${domain}`;
  } catch (err) {
    console.warn("getLeadIngestAddress failed:", err);
    return null;
  }
}

// A forwarded FF email (to leads+<token>@…). If it's a NEW thread, create the
// lead; if it's a follow-up on a thread we already have, append it as an inbound
// turn so the AI takes the next turn — the email backup for the live agent reader.
export async function ingestForwardedFfEmail(
  ingestToken: string,
  raw: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("settings")
    .select("owner_id")
    .eq("lead_ingest_token", ingestToken)
    .maybeSingle();
  if (!data) return false;
  const owner = data.owner_id as string;

  const today = new Date().toISOString().slice(0, 10);
  const ai = await extractFfEmailAI(raw, today);
  const payload: LeadIngestPayload = ai
    ? {
        source: "Furnished Finder",
        guestName: ai.guestName,
        message: ai.message,
        desiredCheckIn: ai.desiredCheckIn,
        desiredCheckOut: ai.desiredCheckOut,
        propertyId: await matchPropertyByName(owner, ai.propertyTitle),
        externalId: ai.threadUrl,
        ffThreadUrl: ai.threadUrl,
        rawEmail: raw,
        needsReview: !ai.guestName || !ai.message,
      }
    : parseFurnishedFinderEmail(raw);
  // Keep the raw thread URL for opening the FF thread (only if it's actually a URL —
  // the regex fallback may put a bare id in external_id), and collapse external_id to
  // its stable form so re-notifications of the same thread match instead of forking.
  payload.ffThreadUrl =
    payload.ffThreadUrl ??
    (payload.externalId && /^https?:\/\//i.test(payload.externalId)
      ? payload.externalId
      : null);
  payload.externalId = normalizeExternalId(payload.externalId);

  // Follow-up on an existing thread → append as an inbound turn + advance. Match by
  // external_id first, then a guest+property fallback if the thread URL drifted.
  if (payload.message) {
    let existingId: string | null = null;
    if (payload.externalId) {
      const { data: existing } = await supabase
        .from("leads")
        .select("id")
        .eq("owner_id", owner)
        .eq("external_id", payload.externalId)
        .maybeSingle();
      existingId = (existing?.id as string) ?? null;
    }
    if (!existingId) {
      existingId = await findOpenLeadByGuest(
        owner,
        payload.guestName ?? null,
        payload.propertyId ?? null,
      );
    }
    if (existingId) {
      return ingestLeadReplyToLead(owner, existingId, payload.message);
    }
  }

  await createLeadFromAgent(owner, payload);
  return true;
}

// Email-only capture: ingest ONE Furnished Finder notification read from the
// owner's Gmail. Dedups by Gmail message id (so the sync cron never re-replies),
// stores the threading metadata (reply-to, Message-ID, Gmail threadId) so we can
// reply in-thread, and routes new threads → createLeadFromAgent, follow-ups →
// ingestLeadReply.
export async function ingestFfFromGmail(
  owner: string,
  msg: GmailMessage,
): Promise<"created" | "appended" | "skipped"> {
  // Claim the message id; a PK conflict means it's already processed.
  const claim = await supabase
    .from("ff_processed")
    .insert({ owner_id: owner, gmail_message_id: msg.id });
  if (claim.error) return "skipped";

  try {
    const today = new Date().toISOString().slice(0, 10);

    // Classify by CONTENT, not sender domain — FF sends both traveler messages and
    // housing requests from leads.furnishedfinder.com. A Traveler Message is repliable
    // (we reply in-thread, below); a "New Tenant Lead" / Housing Request is no-reply and
    // carries the lead's DIRECT contact, so we email them directly. Default to the
    // (repliable) traveler path when ambiguous.
    const hay = `${msg.subject ?? ""}\n${msg.body ?? ""}`;
    const looksTraveler =
      /new message from|you have a new message|reply to this message|respond by replying to this email/i.test(
        hay,
      );
    const looksHousing = /tenant lead|housing request/i.test(hay);
    if (looksHousing && !looksTraveler) {
      return await ingestHousingRequest(owner, msg, today);
    }

    const ai = await extractFfEmailAI(msg.body, today);
    // Regex fallback when the AI is unavailable so the lead still gets a name,
    // message, dates, and thread link instead of landing blank ("Unknown guest").
    const fb = ai ? null : parseFurnishedFinderEmail(msg.body, msg.subject);

    const threadUrl = ai?.threadUrl ?? fb?.ffThreadUrl ?? ffThreadUrl(msg.body);
    // The stable per-conversation anchor: FF's "conversation-<id>@…furnishedfinder.com"
    // reply-to (same for every message in a thread). Prefer it over the thread URL
    // (absent in FF's current format) and the Gmail threadId (changes per email).
    const convKey = ffConversationKey(msg.replyTo || msg.from);
    const meta = {
      ffReplyTo: msg.replyTo || msg.from,
      ffMessageId: msg.messageId,
      ffSubject: msg.subject,
      ffThreadUrl: threadUrl,
      gmailThreadId: msg.threadId,
    };
    const externalId = convKey ?? normalizeExternalId(threadUrl) ?? msg.threadId;
    const guestName = ai?.guestName ?? fb?.guestName ?? null;
    const message = ai?.message ?? fb?.message ?? null;
    const desiredCheckIn = ai?.desiredCheckIn ?? fb?.desiredCheckIn ?? null;
    const desiredCheckOut = ai?.desiredCheckOut ?? fb?.desiredCheckOut ?? null;
    const propertyId = await matchPropertyByName(
      owner,
      ai?.propertyTitle ?? fb?.propertyTitle ?? null,
    );

    // Match an existing thread: by external_id first; then, for the conversation key,
    // also by ff_reply_to (catches leads created before convKey became the external_id);
    // then a guest+property fallback. This stops a follow-up from forking a new lead.
    let existingId: string | null = null;
    if (externalId) {
      const { data: existing } = await supabase
        .from("leads")
        .select("id")
        .eq("owner_id", owner)
        .eq("external_id", externalId)
        .maybeSingle();
      existingId = (existing?.id as string) ?? null;
    }
    if (!existingId && convKey) {
      const { data: existing } = await supabase
        .from("leads")
        .select("id")
        .eq("owner_id", owner)
        .eq("ff_reply_to", convKey)
        .limit(1);
      existingId = (existing?.[0]?.id as string) ?? null;
    }
    if (!existingId) {
      existingId = await findOpenLeadByGuest(owner, guestName, propertyId);
    }

    if (existingId) {
      if (message) {
        await ingestLeadReplyToLead(owner, existingId, message, meta);
      } else {
        await supabase
          .from("leads")
          .update({
            ff_reply_to: meta.ffReplyTo,
            ff_message_id: meta.ffMessageId,
            ff_subject: meta.ffSubject,
            gmail_thread_id: meta.gmailThreadId,
            // Don't wipe a previously-captured thread URL if this email lacked one.
            ...(meta.ffThreadUrl ? { ff_thread_url: meta.ffThreadUrl } : {}),
          })
          .eq("id", existingId);
      }
      return "appended";
    }

    // Nothing actionable extracted (no name and no message) — almost certainly an FF
    // system/receipt email, not an inquiry. Don't create a blank "Unknown" lead.
    if (!guestName && !message) return "skipped";

    await createLeadFromAgent(owner, {
      source: "Furnished Finder",
      guestName,
      message,
      desiredCheckIn,
      desiredCheckOut,
      propertyId,
      externalId,
      rawEmail: msg.body,
      needsReview: !guestName || !message,
      ...meta,
    });
    return "created";
  } catch (e) {
    // Release the claim so a later run can retry.
    await supabase
      .from("ff_processed")
      .delete()
      .eq("owner_id", owner)
      .eq("gmail_message_id", msg.id);
    throw e;
  }
}

// A no-reply "New Tenant Lead" / housing request: parse the lead's direct contact
// and create a lead we'll email DIRECTLY (ff_reply_to = the lead's email, no FF
// thread). createLeadFromAgent runs the AI's first reach-out; the lead's replies
// route back via the lr+<reply_token> address.
async function ingestHousingRequest(
  owner: string,
  msg: GmailMessage,
  today: string,
): Promise<"created" | "appended" | "skipped"> {
  const lead = await extractFfLeadAI(msg.body, today);
  // Regex fallback when the AI is down — the parser can still recover the lead's
  // direct (non-FF) email, name, and message so the lead isn't blank/unreachable.
  const fb = lead ? null : parseFurnishedFinderEmail(msg.body, msg.subject);
  const rawEmail = (lead?.email ?? fb?.guestEmail)?.trim().toLowerCase() || null;
  // Validate the LLM/regex-extracted email is a syntactically valid address before
  // using it as an autonomous send target. A malformed or injected value (e.g. a
  // value containing CRLF or no @-sign) is dropped; the lead lands in the operator's
  // review queue instead of being sent to an unverified address.
  const email =
    rawEmail && /^[^\s@\r\n]+@[^\s@\r\n]+\.[^\s@\r\n]+$/.test(rawEmail)
      ? rawEmail
      : null;
  const externalId = email ? `housing-request:${email}` : msg.threadId;

  // Housing requests don't thread; one lead per request. Skip if we already have it.
  const { data: existing } = await supabase
    .from("leads")
    .select("id")
    .eq("owner_id", owner)
    .eq("external_id", externalId)
    .maybeSingle();
  if (existing) return "skipped";

  // A housing request is a cold first outreach: createLeadFromAgent decides whether
  // to send, draft, or hold from the owner's autonomy settings (no reachable email
  // → it holds for the operator).
  await createLeadFromAgent(
    owner,
    {
      source: "Furnished Finder",
      guestName: lead?.guestName ?? fb?.guestName ?? null,
      guestEmail: email,
      phone: lead?.phone ?? fb?.phone ?? null,
      message: lead?.message ?? fb?.message ?? null,
      desiredCheckIn: lead?.moveIn ?? fb?.desiredCheckIn ?? null,
      desiredCheckOut: lead?.moveOut ?? fb?.desiredCheckOut ?? null,
      propertyId: await matchPropertyByName(
        owner,
        lead?.propertyTitle ?? fb?.propertyTitle ?? null,
      ),
      externalId,
      rawEmail: msg.body,
      needsReview: !email, // no valid direct email → the operator handles it
      ffReplyTo: email, // we reply straight to the lead
      ffSubject: lead?.location
        ? `Your housing request in ${lead.location}`
        : "Your housing request",
      replyToken: newToken(),
    },
    { cold: true },
  );
  return "created";
}
