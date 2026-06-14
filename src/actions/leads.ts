"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import { createReservation } from "@/actions/reservations";
import { bodyToHtml, deliverEmail } from "@/lib/email";
import { buildContext, SAMPLE_CONTEXT } from "@/lib/email-vars";
import {
  enrichLeadAI,
  scoreLeadAI,
  draftResponseAI,
  extractFfEmailAI,
  type EnrichResult,
} from "@/lib/lead-ai";
import { parseFurnishedFinderEmail } from "@/lib/ff-parse";
import {
  DEFAULT_SETTINGS,
  type Lead,
  type LeadIngestPayload,
  type LeadStage,
  type Property,
  type Settings,
} from "@/lib/types";

/* ---------- shared helpers ---------- */

async function appOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const proto =
    host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

function portalUrl(origin: string, token: string): string {
  return `${origin}/portal/${token}`;
}

function newToken(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

// Full settings for an owner, read without a session (lead pipeline runs from the
// session-less agent ingest path too). Merges over defaults like getSettings().
async function loadOwnerSettings(owner: string): Promise<Settings> {
  const { data } = await supabase
    .from("settings")
    .select("*")
    .eq("owner_id", owner)
    .maybeSingle();
  return { ...DEFAULT_SETTINGS, ...((data as Partial<Settings>) ?? {}) };
}

function senderSettingsFor(s: Settings) {
  return {
    from_email: s.from_email,
    from_name: s.from_name,
    company_name: s.company_name,
    inbound_domain: s.inbound_domain,
    reply_to: s.reply_to,
  };
}

async function loadProperty(
  owner: string,
  propertyId: string | null,
): Promise<Property | null> {
  if (!propertyId) return null;
  const { data } = await supabase
    .from("properties")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", propertyId)
    .maybeSingle();
  return (data as Property) ?? null;
}

// Is this property free for the lead's desired window? null when we can't tell
// (missing property or dates). Mirrors the reservation overlap predicate.
async function propertyAvailable(
  owner: string,
  lead: Pick<Lead, "property_id" | "desired_check_in" | "desired_check_out">,
): Promise<boolean | null> {
  if (!lead.property_id || !lead.desired_check_in || !lead.desired_check_out)
    return null;
  const { data, error } = await supabase
    .from("reservations")
    .select("id")
    .eq("owner_id", owner)
    .eq("property_id", lead.property_id)
    .in("status", ["Confirmed", "Active", "Completed"])
    .lt("check_in", lead.desired_check_out)
    .gt("check_out", lead.desired_check_in)
    .limit(1);
  if (error) return null;
  return (data?.length ?? 0) === 0;
}

/* ---------- reads ---------- */

export async function listLeads(opts?: { stage?: LeadStage }): Promise<Lead[]> {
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
    return (data ?? []) as Lead[];
  } catch (err) {
    console.warn("listLeads failed:", err);
    return [];
  }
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

export async function createLeadFromAgent(
  ownerId: string,
  payload: LeadIngestPayload,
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

  // Run enrich → score → draft (and maybe auto-send) inline so the operator sees
  // a fully-worked lead the moment it lands.
  await runLeadPipeline(leadId);

  return { leadId, portalUrl: portalUrl(origin, tok) };
}

/* ---------- the AI pipeline ---------- */

// Enrich, score, and (per autonomy) draft/send the first response. Resolves the
// owner from the lead row so it works both session-less (agent) and in-session.
export async function runLeadPipeline(leadId: string): Promise<void> {
  const { data: leadRow, error } = await supabase
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .maybeSingle();
  if (error || !leadRow) {
    console.warn("runLeadPipeline: lead not found", leadId);
    return;
  }
  const lead = leadRow as Lead;
  const owner = lead.owner_id;
  const settings = await loadOwnerSettings(owner);
  const property = await loadProperty(owner, lead.property_id);

  // 1) enrich
  const enrichment = await enrichLeadAI({
    message: lead.inquiry_message,
    guestName: lead.guest_name,
    desiredCheckIn: lead.desired_check_in,
    desiredCheckOut: lead.desired_check_out,
    source: lead.source,
    rawEmail: lead.raw_email,
  });

  // 2) score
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
  const patch: Record<string, unknown> = {
    profession: enrichment.profession,
    employer: enrichment.employer,
    profile_summary: enrichment.profile_summary,
    enrichment,
    enriched_at: now,
    score: score.score,
    score_tier: score.tier,
    score_reasons: score.reasons,
    scored_at: now,
    last_activity_at: now,
  };

  // 3) draft (skipped in 'manual' autonomy)
  if (settings.lead_autonomy !== "manual") {
    const draft = await buildDraft(owner, lead, enrichment, settings, property);
    patch.draft_subject = draft.subject;
    patch.draft_body = draft.body;
    patch.draft_status = "drafted";
    patch.drafted_at = now;
  }

  await supabase.from("leads").update(patch).eq("id", leadId);

  // 4) auto-send
  if (settings.lead_autonomy === "auto" && patch.draft_status === "drafted") {
    await sendLeadResponse(leadId);
  }

  revalidatePath("/");
  revalidatePath(`/leads/${leadId}`);
}

// Build a first-response draft from a lead, using the binder-powered context.
async function buildDraft(
  owner: string,
  lead: Lead,
  enrichment: EnrichResult,
  settings: Settings,
  property: Property | null,
): Promise<{ subject: string; body: string }> {
  const origin = await appOrigin();
  const ctx = buildContext({ reservation: null, property, settings });
  return draftResponseAI(
    {
      guestName: lead.guest_name,
      message: lead.inquiry_message,
      enrichment,
      voiceSample: settings.ai_voice_sample,
      signoff: settings.ai_signoff,
      portalUrl: portalUrl(origin, lead.portal_token ?? ""),
    },
    ctx,
  );
}

/* ---------- draft editing (in-session) ---------- */

export async function updateDraft(
  id: string,
  subject: string,
  body: string,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("leads")
    .update({
      draft_subject: subject,
      draft_body: body,
      draft_status: "drafted",
      drafted_at: new Date().toISOString(),
    })
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`/leads/${id}`);
}

export async function regenerateDraft(id: string): Promise<void> {
  const owner = await currentOwner();
  const lead = await getLead(id);
  if (!lead) return;
  const settings = await loadOwnerSettings(owner);
  const property = await loadProperty(owner, lead.property_id);
  const enrichment: EnrichResult =
    (lead.enrichment as EnrichResult | null) ?? {
      profession: lead.profession,
      employer: lead.employer,
      profile_summary: lead.profile_summary ?? "",
      signals: [],
    };
  const draft = await buildDraft(owner, lead, enrichment, settings, property);
  await supabase
    .from("leads")
    .update({
      draft_subject: draft.subject,
      draft_body: draft.body,
      draft_status: "drafted",
      drafted_at: new Date().toISOString(),
    })
    .eq("owner_id", owner)
    .eq("id", id);
  revalidatePath(`/leads/${id}`);
}

// "Approve" in the UI == approve & send.
export async function approveDraft(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  return sendLeadResponse(id);
}

/* ---------- send the first response ---------- */

// Email the drafted first response (when we have an email), thread it for replies,
// mark it sent, and advance the lead to 'contacted'. The FF copy is exposed to the
// browser agent via the outbox so it can post the same reply on Furnished Finder.
// Resolves owner from the lead row so it works session-less (auto autonomy).
export async function sendLeadResponse(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const { data: leadRow } = await supabase
    .from("leads")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  const lead = leadRow as Lead | null;
  if (!lead) return { ok: false, error: "Lead not found." };
  if (!lead.draft_body) return { ok: false, error: "Generate a draft first." };

  const owner = lead.owner_id;
  const settings = await loadOwnerSettings(owner);
  const subject = lead.draft_subject || "Your inquiry";
  const body = lead.draft_body;
  const now = new Date().toISOString();

  // Send by email when we have one, threading replies into the inbox.
  if (lead.guest_email) {
    const replyToken = newToken();
    const { data: thread } = await supabase
      .from("message_threads")
      .insert({
        owner_id: owner,
        guest_name: lead.guest_name,
        guest_email: lead.guest_email,
        channel: lead.source,
        subject,
        reply_token: replyToken,
        last_message_at: now,
        unread: false,
      })
      .select("id")
      .single();

    const res = await deliverEmail(owner, {
      to: lead.guest_email,
      subject,
      html: bodyToHtml(body, settings.company_name),
      settings: senderSettingsFor(settings),
      replyToToken: replyToken,
    });
    if (res.error) return { ok: false, error: res.error };

    if (thread?.id) {
      await supabase.from("messages").insert({
        owner_id: owner,
        thread_id: thread.id,
        direction: "sent",
        body,
      });
      if (res.gmailThreadId) {
        await supabase
          .from("message_threads")
          .update({ gmail_thread_id: res.gmailThreadId })
          .eq("id", thread.id);
      }
    }
  }

  await supabase
    .from("leads")
    .update({
      draft_status: "sent",
      sent_at: now,
      stage: "contacted",
      last_activity_at: now,
    })
    .eq("id", id);

  await logEvent({
    recordType: "lead",
    recordId: id,
    verb: "sent",
    detail: lead.guest_email
      ? `First response emailed to ${lead.guest_email}`
      : "First response approved (queued for Furnished Finder)",
    ownerId: owner,
  });

  revalidatePath("/");
  revalidatePath(`/leads/${id}`);
  return { ok: true };
}

/* ---------- portal (session-less, token-scoped) ---------- */

// Public, token-scoped reader for the portal page (no session).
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
  // Only advance forward from the early stages — never rewind a converted lead.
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

/* ---------- convert ---------- */

export async function convertLeadToReservation(
  id: string,
): Promise<{ ok: boolean; reservationId?: string; error?: string }> {
  const owner = await currentOwner();
  const lead = await getLead(id);
  if (!lead) return { ok: false, error: "Lead not found." };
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

  // Carry the guest email onto the reservation, link, and advance the lead.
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
      last_activity_at: new Date().toISOString(),
    })
    .eq("owner_id", owner)
    .eq("id", id);

  await logEvent({
    recordType: "lead",
    recordId: id,
    verb: "linked",
    detail: "Converted to a reservation",
    ownerId: owner,
  });

  revalidatePath("/");
  revalidatePath(`/leads/${id}`);
  return { ok: true, reservationId: res.reservation.id };
}

/* ---------- outbox (for the FF browser agent) ---------- */

export interface OutboxItem {
  leadId: string;
  externalId: string | null; // FF thread URL — where the agent posts the reply
  guestName: string | null;
  body: string;
}

// FF replies that have been sent/approved in-app but not yet posted back on FF.
export async function listOutbox(ownerId: string): Promise<OutboxItem[]> {
  const { data, error } = await supabase
    .from("leads")
    .select("id, external_id, guest_name, draft_body")
    .eq("owner_id", ownerId)
    .eq("source", "Furnished Finder")
    .eq("draft_status", "sent")
    .is("ff_reply_posted_at", null);
  if (error) return [];
  return (data ?? [])
    .filter((r) => r.draft_body)
    .map((r) => ({
      leadId: r.id as string,
      externalId: (r.external_id as string) ?? null,
      guestName: (r.guest_name as string) ?? null,
      body: r.draft_body as string,
    }));
}

export async function markFfPosted(
  ownerId: string,
  leadId: string,
): Promise<void> {
  await supabase
    .from("leads")
    .update({ ff_reply_posted_at: new Date().toISOString() })
    .eq("owner_id", ownerId)
    .eq("id", leadId);
}

/* ---------- FF email-forward capture (resend-inbound webhook) ---------- */

// The per-owner address operators forward Furnished Finder notifications to.
// Lazily mints the token on first read. Returns null if no platform inbound
// domain is configured.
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
    if (error) return null; // column missing (pre-migration) — degrade gracefully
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

// Map a forwarded FF email (addressed to leads+<token>@…) back to its owner,
// parse it, and create the lead. Session-less; returns whether it matched.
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

  // Prefer the AI extractor (handles the new templated FF email + prose dates);
  // fall back to the regex parser when no API key is configured.
  const today = new Date().toISOString().slice(0, 10);
  const ai = await extractFfEmailAI(raw, today);

  let payload: LeadIngestPayload;
  if (ai) {
    payload = {
      source: "Furnished Finder",
      guestName: ai.guestName,
      message: ai.message,
      desiredCheckIn: ai.desiredCheckIn,
      desiredCheckOut: ai.desiredCheckOut,
      propertyId: await matchPropertyByName(owner, ai.propertyTitle),
      // The FF thread URL is the agent's handle for posting the reply back.
      externalId: ai.threadUrl,
      rawEmail: raw,
      needsReview: !ai.guestName || !ai.message,
    };
  } else {
    payload = parseFurnishedFinderEmail(raw);
  }

  await createLeadFromAgent(owner, payload);
  return true;
}

// Match an FF property title against this owner's properties by name. Tries exact
// (case-insensitive) then a contains match. Returns null when ambiguous/none.
async function matchPropertyByName(
  owner: string,
  title: string | null,
): Promise<string | null> {
  if (!title) return null;
  const { data } = await supabase
    .from("properties")
    .select("id, name")
    .eq("owner_id", owner);
  const rows = (data ?? []) as { id: string; name: string }[];
  const t = title.trim().toLowerCase();
  const exact = rows.find((r) => r.name?.trim().toLowerCase() === t);
  if (exact) return exact.id;
  const contains = rows.filter(
    (r) => r.name && (t.includes(r.name.toLowerCase()) || r.name.toLowerCase().includes(t)),
  );
  return contains.length === 1 ? contains[0].id : null;
}
