import "server-only";
import { headers } from "next/headers";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_SETTINGS,
  type Lead,
  type LeadAutonomy,
  type Property,
  type Reservation,
  type Settings,
} from "@/lib/types";
import type { ConverseKB } from "@/lib/converse-ai";

// Session-less context builders shared by the lead capture path and the
// conversation engine. No currentOwner() — owner is always passed in (resolved
// from the lead row), so these work from the agent/webhook/portal entry points.

export function newToken(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

// Normalize an FF thread URL so re-notifications of the same thread collapse to one
// external_id: lowercase host, drop query/fragment, strip a trailing slash. FF's
// notification links often vary by tracking params or a trailing slash between
// emails; without this a follow-up forks a brand-new lead and the AI cold-starts.
// Non-URL ids (a bare Gmail threadId, or "housing-request:<email>") pass through.
export function normalizeExternalId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname}`.replace(/\/+$/, "");
  } catch {
    return s;
  }
}

export async function appOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const proto =
    host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

export function portalUrl(origin: string, token: string): string {
  return `${origin}/portal/${token}`;
}

export async function loadOwnerSettings(owner: string): Promise<Settings> {
  const { data } = await supabase
    .from("settings")
    .select("*")
    .eq("owner_id", owner)
    .maybeSingle();
  return { ...DEFAULT_SETTINGS, ...((data as Partial<Settings>) ?? {}) };
}

export async function loadProperty(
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

// A reservation's conversation is the lead pointing at it. Look it up, and create
// one if the booking has never been written to — automations reach here when a
// rule fires, the Messages tab reaches here on the operator's first send. Both
// must land on the SAME row, or a guest ends up with two half-threads.
//
// auto_engage stays false: this is booked-guest ops comms, not AI outreach. The
// subject matters — deliverLeadReply falls back to "your inquiry" without one,
// which reads as nonsense to someone who already booked.
export async function findOrCreateLeadForReservation(
  owner: string,
  r: Reservation,
  propertyName?: string | null,
): Promise<Lead | null> {
  const { data: existing } = await supabase
    .from("leads")
    .select("*")
    .eq("owner_id", owner)
    .eq("reservation_id", r.id)
    .order("created_at", { ascending: true })
    .limit(1);
  const found = (existing?.[0] as Lead) ?? null;
  if (found) return found;

  const { data: created, error } = await supabase
    .from("leads")
    .insert({
      owner_id: owner,
      stage: "active",
      source: r.platform,
      reservation_id: r.id,
      guest_name: r.guest_name,
      guest_email: r.guest_email,
      property_id: r.property_id,
      subject: propertyName ? `Your stay at ${propertyName}` : "Your stay",
      reply_token: newToken(),
      auto_engage: false,
    })
    .select("*")
    .single();
  if (error) {
    console.warn("findOrCreateLeadForReservation failed:", error.message);
    return null;
  }
  return created as Lead;
}

// The same, from a reservation id alone — the entry point for every path that
// mails a booked guest (the composer, "Send lease", a booking decision). They all
// have to land on ONE thread: a second lead pointing at the same reservation is
// invisible to the Messages tab, which reads the oldest, so the email looks like
// it never sent.
export async function leadForReservationId(
  owner: string,
  reservationId: string,
): Promise<Lead | null> {
  const { data } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  const reservation = (data as Reservation) ?? null;
  if (!reservation) return null;
  const property = await loadProperty(owner, reservation.property_id);
  const lead = await findOrCreateLeadForReservation(owner, reservation, property?.name);
  if (!lead) return null;

  // The lead copies guest details at creation, so a booking that gained an email
  // afterwards would leave the thread with no way to reach anyone. Carry it over
  // — otherwise the composer offers a channel the send path can't deliver on.
  const patch: Record<string, string> = {};
  if (!lead.guest_email && reservation.guest_email)
    patch.guest_email = reservation.guest_email;
  if (!lead.guest_name && reservation.guest_name)
    patch.guest_name = reservation.guest_name;
  if (Object.keys(patch).length === 0) return lead;

  const { data: updated } = await supabase
    .from("leads")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", lead.id)
    .select("*")
    .single();
  return (updated as Lead) ?? lead;
}

// Is this property free for the lead's desired window? null when we can't tell.
export async function propertyAvailable(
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
    .lt("check_in", lead.desired_check_out)
    .gt("check_out", lead.desired_check_in)
    .limit(1);
  if (error) return null;
  return (data?.length ?? 0) === 0;
}

// The monthly price the AI must never negotiate below: an explicit per-property
// floor, else list rent minus the max discount %.
export function floorPriceFor(
  property: Property | null,
  settings: Settings,
): number | null {
  if (property?.floor_price != null) return property.floor_price;
  const list = property?.monthly_rent ?? null;
  if (list == null) return null;
  const pct = settings.max_discount_pct ?? 0;
  return Math.round(list * (1 - pct / 100));
}

export interface VacancyAnalysis {
  maxDays: number | null; // the operator's limit (null = unset / not enforced)
  beforeGapDays: number | null; // idle days between the prior booking and check-in
  afterGapDays: number | null; // idle days between check-out and the next booking
  createsGap: boolean; // a neighbor exists and its gap exceeds maxDays
}

function daysBetween(aIso: string, bIso: string): number {
  return Math.round((Date.parse(aIso) - Date.parse(bIso)) / 86_400_000);
}

// Would accepting [checkIn, checkOut) strand an idle gap larger than the operator's
// limit next to an existing booking? Looks at the nearest occupying reservation
// before check-in and after check-out for the same property.
export async function vacancyAnalysis(
  owner: string,
  propertyId: string | null,
  checkIn: string | null,
  checkOut: string | null,
  maxDays: number | null,
): Promise<VacancyAnalysis> {
  const none: VacancyAnalysis = {
    maxDays,
    beforeGapDays: null,
    afterGapDays: null,
    createsGap: false,
  };
  if (maxDays == null || !propertyId || !checkIn || !checkOut) return none;

  // Every reservation occupies its dates, so no status filter is needed.
  const [before, after] = await Promise.all([
    supabase
      .from("reservations")
      .select("check_out")
      .eq("owner_id", owner)
      .eq("property_id", propertyId)
      .lte("check_out", checkIn)
      .order("check_out", { ascending: false })
      .limit(1),
    supabase
      .from("reservations")
      .select("check_in")
      .eq("owner_id", owner)
      .eq("property_id", propertyId)
      .gte("check_in", checkOut)
      .order("check_in", { ascending: true })
      .limit(1),
  ]);

  const prevOut = (before.data?.[0]?.check_out as string) ?? null;
  const nextIn = (after.data?.[0]?.check_in as string) ?? null;
  const beforeGapDays = prevOut ? daysBetween(checkIn, prevOut) : null;
  const afterGapDays = nextIn ? daysBetween(nextIn, checkOut) : null;
  const createsGap =
    (beforeGapDays != null && beforeGapDays > maxDays) ||
    (afterGapDays != null && afterGapDays > maxDays);

  return { maxDays, beforeGapDays, afterGapDays, createsGap };
}

// Match an FF property title against this owner's properties by name (exact, then
// a single contains-match). Returns null when ambiguous or none.
export async function matchPropertyByName(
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
    (r) =>
      r.name &&
      (t.includes(r.name.toLowerCase()) || r.name.toLowerCase().includes(t)),
  );
  return contains.length === 1 ? contains[0].id : null;
}

export function buildKB(settings: Settings): ConverseKB {
  return {
    companyName: settings.company_name,
    persona: settings.kb_persona,
    voiceSample: settings.ai_voice_sample,
    signoff: settings.ai_signoff,
    policies: settings.kb_policies,
    faqs: settings.kb_faqs,
    maxDiscountPct: settings.max_discount_pct,
    minStayNights: settings.min_stay_nights,
    directPhone: settings.direct_phone,
    directEmail: settings.direct_email,
    outreachTone: settings.outreach_tone,
    outreachInstructions: settings.outreach_instructions,
  };
}

// Plain-text property facts the AI may quote. SENSITIVE access creds (wifi
// password, lockbox code, account numbers, appliance serials) are deliberately
// excluded — those are only shared after booking.
export async function buildPropertyFacts(
  owner: string,
  property: Property | null,
): Promise<string> {
  if (!property) return "";
  const lines: string[] = [];
  const add = (label: string, v: unknown) => {
    if (v != null && v !== "") lines.push(`- ${label}: ${v}`);
  };
  add("Name", property.name);
  add("Address", property.address);
  add("Bedrooms", property.bedrooms);
  add("Bathrooms", property.bathrooms);
  add("Sleeps", property.max_guests);
  add("Monthly rent (list)", property.monthly_rent != null ? `$${property.monthly_rent}` : null);
  add("Cleaning fee", property.cleaning_fee != null ? `$${property.cleaning_fee}` : null);
  add("Pet fee", property.pet_fee != null ? `$${property.pet_fee}` : null);
  add("Check-in time", property.check_in_time);
  add("Check-out time", property.check_out_time);
  add("Parking", property.parking_notes);
  add("Trash day", property.trash_day);
  add("House rules", property.house_rules);

  // Binder: appliances (no serials) + utilities (no account numbers) help answer
  // "is there a washer?" / "who's the internet provider?" without leaking creds.
  const [{ data: appliances }, { data: utilities }] = await Promise.all([
    supabase
      .from("appliances")
      .select("category, name, brand")
      .eq("owner_id", owner)
      .eq("property_id", property.id),
    supabase
      .from("utilities")
      .select("type, provider")
      .eq("owner_id", owner)
      .eq("property_id", property.id),
  ]);
  const appl = (appliances ?? [])
    .map((a) => [a.name, a.brand, a.category].filter(Boolean).join(" "))
    .filter(Boolean);
  if (appl.length) lines.push(`- Appliances: ${appl.join("; ")}`);
  const utils = (utilities ?? [])
    .map((u) => [u.type, u.provider].filter(Boolean).join(" — "))
    .filter(Boolean);
  if (utils.length) lines.push(`- Utilities: ${utils.join("; ")}`);

  return lines.join("\n");
}

// Set the global AI autonomy for an owner without a session.
//
// Deliberately here rather than as a new export on actions/settings.ts: an
// action export is a POST endpoint, and updateSettings takes an arbitrary
// Partial<Settings>, so an owner-parameterised version of it would let a forged
// request rewrite any owner's entire settings row. A lib/ function is only
// reachable from server code that already imported it — the Slack route, after
// verifying the request signature.
export async function setLeadAutonomyForOwner(
  owner: string,
  mode: LeadAutonomy,
): Promise<void> {
  const { error } = await supabase
    .from("settings")
    .upsert({ owner_id: owner, lead_autonomy: mode }, { onConflict: "owner_id" });
  if (error) throw new Error(error.message);
}
