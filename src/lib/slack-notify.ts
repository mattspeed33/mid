import "server-only";
import { supabase } from "@/lib/supabase";
import { postCard, rememberCard, isSlackConnected } from "@/lib/slack";
import {
  bookingRequestCard,
  inboundMessageCard,
  newLeadCard,
  paymentCard,
  type PaymentKind,
} from "@/lib/slack-blocks";
import { formatMoney } from "@/lib/format";
import { nightsBetween } from "@/lib/pricing";

// The seam between business logic and Slack. Every function takes an explicit
// ownerId — all four call sites run session-less — loads only what its card
// needs, and swallows every failure.
//
// The contract is notifyOwner's, stated plainly: a notification must never
// break the thing that triggered it. These sit inside the Stripe webhook and
// the inbound-email ingest; a Slack outage costs a card, never a payment record
// or a guest's message. Nothing here throws.

// appOrigin() reads request headers, which aren't available in every caller
// (the Stripe webhook has them; a cron does not). APP_URL is the stable answer;
// fall back to the deployment URL Vercel injects.
export function appUrl(): string {
  const raw =
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "");
  return raw.replace(/\/$/, "");
}

export function leadUrl(id: string): string {
  return `${appUrl()}/leads/${id}`;
}
export function reservationUrl(id: string): string {
  return `${appUrl()}/reservations/${id}`;
}
export function requestsUrl(): string {
  return `${appUrl()}/requests`;
}

interface LeadRow {
  id: string;
  guest_name: string | null;
  source: string | null;
  property_id: string | null;
  desired_check_in: string | null;
  desired_check_out: string | null;
  inquiry_message: string | null;
  score: number | null;
  tier: string | null;
  auto_engage: boolean | null;
  last_ai_action: string | null;
  needs_attention: boolean | null;
  attention_reason: string | null;
}

const LEAD_COLS =
  "id, guest_name, source, property_id, desired_check_in, desired_check_out, inquiry_message, score, tier, auto_engage, last_ai_action, needs_attention, attention_reason";

async function loadLead(owner: string, leadId: string): Promise<LeadRow | null> {
  const { data } = await supabase
    .from("leads")
    .select(LEAD_COLS)
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  return (data as LeadRow) ?? null;
}

async function propertyName(owner: string, id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data } = await supabase
    .from("properties")
    .select("name")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  return (data?.name as string) ?? null;
}

// One line describing where the AI stands, so a card says whether it's already
// handled rather than leaving the operator to guess.
function aiState(lead: LeadRow): string | null {
  if (lead.auto_engage === false) return "⏸ AI paused on this lead";
  if (lead.needs_attention && lead.attention_reason) return `⚠️ ${lead.attention_reason}`;
  if (lead.last_ai_action === "sent") return "AI already replied";
  if (lead.last_ai_action === "drafted") return "AI drafted a reply for your approval";
  return null;
}

/* ---------- the four events ---------- */

export async function notifySlackNewLead(owner: string, leadId: string): Promise<void> {
  try {
    if (!(await isSlackConnected(owner))) return;
    const lead = await loadLead(owner, leadId);
    if (!lead) return;
    const card = newLeadCard({
      leadId,
      guestName: lead.guest_name,
      source: lead.source ?? "Direct",
      propertyName: await propertyName(owner, lead.property_id),
      dates: lead.desired_check_in
        ? `${lead.desired_check_in} → ${lead.desired_check_out ?? "?"}`
        : null,
      inquiry: lead.inquiry_message,
      score: lead.score,
      tier: lead.tier,
      autoEngage: lead.auto_engage !== false,
      aiState: aiState(lead),
      url: leadUrl(leadId),
    });
    const res = await postCard(owner, card);
    if (res?.ok && res.channel && res.ts)
      await rememberCard(owner, "lead", leadId, res.channel, res.ts);
  } catch (e) {
    console.warn("notifySlackNewLead failed:", e instanceof Error ? e.message : e);
  }
}

export async function notifySlackInboundMessage(
  owner: string,
  leadId: string,
  body: string,
): Promise<void> {
  try {
    if (!(await isSlackConnected(owner))) return;
    const lead = await loadLead(owner, leadId);
    if (!lead) return;
    await postCard(
      owner,
      inboundMessageCard({
        leadId,
        guestName: lead.guest_name,
        body,
        propertyName: await propertyName(owner, lead.property_id),
        autoEngage: lead.auto_engage !== false,
        aiState: aiState(lead),
        url: leadUrl(leadId),
      }),
    );
  } catch (e) {
    console.warn("notifySlackInboundMessage failed:", e instanceof Error ? e.message : e);
  }
}

export async function notifySlackBookingRequest(
  owner: string,
  requestId: string,
): Promise<void> {
  try {
    if (!(await isSlackConnected(owner))) return;
    const { data } = await supabase
      .from("booking_requests")
      .select(
        "id, guest_name, property_id, check_in, check_out, guests, bringing_pet, message, quoted_total, properties(name)",
      )
      .eq("owner_id", owner)
      .eq("id", requestId)
      .maybeSingle();
    if (!data) return;
    const r = data as unknown as {
      id: string;
      guest_name: string | null;
      check_in: string;
      check_out: string;
      guests: number | null;
      bringing_pet: boolean;
      message: string | null;
      quoted_total: number | null;
      properties: { name: string } | null;
    };
    const card = bookingRequestCard({
      requestId,
      guestName: r.guest_name,
      propertyName: r.properties?.name ?? "a property",
      checkIn: r.check_in,
      checkOut: r.check_out,
      nights: nightsBetween(r.check_in, r.check_out),
      guests: r.guests,
      pet: r.bringing_pet,
      quotedTotal: r.quoted_total != null ? formatMoney(r.quoted_total) : null,
      message: r.message,
      url: requestsUrl(),
    });
    const res = await postCard(owner, card);
    if (res?.ok && res.channel && res.ts)
      await rememberCard(owner, "booking_request", requestId, res.channel, res.ts);
  } catch (e) {
    console.warn("notifySlackBookingRequest failed:", e instanceof Error ? e.message : e);
  }
}

export async function notifySlackPayment(
  owner: string,
  kind: PaymentKind,
  reservationId: string,
  detail: string,
): Promise<void> {
  try {
    if (!(await isSlackConnected(owner))) return;
    const { data } = await supabase
      .from("reservations")
      .select("id, guest_name, property_id")
      .eq("owner_id", owner)
      .eq("id", reservationId)
      .maybeSingle();
    if (!data) return;
    await postCard(
      owner,
      paymentCard({
        kind,
        guestName: (data.guest_name as string) ?? null,
        propertyName: await propertyName(owner, (data.property_id as string) ?? null),
        detail,
        url: reservationUrl(reservationId),
      }),
    );
  } catch (e) {
    console.warn("notifySlackPayment failed:", e instanceof Error ? e.message : e);
  }
}
