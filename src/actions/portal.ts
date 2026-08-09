"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { appOrigin, loadOwnerSettings, propertyAvailable } from "@/lib/lead-context";
import { logEvent } from "@/actions/events";
import { geocodeArea, jitter } from "@/lib/geocode";
import { basisForOwner, propertyPricing } from "@/lib/availability";
import { computeReservationTotal, RENT_DAYS_BASIS } from "@/lib/pricing";
import { operatorEmail, sendAudited } from "@/lib/notify";
import { notifySlackBookingRequest } from "@/lib/slack-notify";

// The public tenant booking portal (token-scoped, no login). Owner is resolved
// from the lead row — same session-less pattern as signLease/markPortalOpened.
// Never returns owner_id or access credentials (wifi pass, lockbox, account #s).

export interface PortalProperty {
  id: string;
  name: string;
  location: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  maxGuests: number | null;
  monthlyRent: number | null;
  cleaningFee: number | null;
  petFee: number | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  parking: string | null;
  houseRules: string | null;
  headline: string | null;
  description: string | null;
  photos: string[]; // public image URLs, in display order
  amenities: string[];
  bookedRanges: { start: string; end: string }[]; // occupied [start, end) — exclusive end
  lat: number | null; // approximate (area-level, jittered) map pin — null if ungeocodable
  lng: number | null;
}

export interface PortalData {
  companyName: string;
  minStayNights: number | null; // shown as a hint on the booking calendar
  // The owner's rent_days_basis, so the quote the guest sees is computed with
  // the same engine (and the same basis) that prices the reservation.
  rentDaysBasis: number;
  guest: { name: string | null; email: string | null; phone: string | null };
  selectedPropertyId: string | null;
  desired: { checkIn: string | null; checkOut: string | null };
  request: {
    status: "Requested" | "Confirmed" | "Declined";
    propertyName: string | null;
    checkIn: string;
    checkOut: string;
    declineReason: string | null;
  } | null;
  properties: PortalProperty[];
}

// City/area from a freeform address — drop the leading street segment so we
// geocode (and show) the neighborhood, not the exact pin. Mirrors the client
// helper of the same name in portal-booking.tsx.
function areaOf(address: string): string {
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return address.trim();
  return parts.slice(1).join(", ");
}

export async function getPortalData(token: string): Promise<PortalData | null> {
  const { data: lead } = await supabase
    .from("leads")
    .select(
      "id, owner_id, guest_name, guest_email, guest_phone, property_id, desired_check_in, desired_check_out, reservation_id, last_ai_action",
    )
    .eq("portal_token", token)
    .maybeSingle();
  if (!lead) return null;
  const owner = lead.owner_id as string;
  const settings = await loadOwnerSettings(owner);

  const { data: props } = await supabase
    .from("properties")
    .select(
      "id, name, address, bedrooms, bathrooms, max_guests, monthly_rent, cleaning_fee, pet_fee, check_in_time, check_out_time, parking_notes, house_rules, headline, description, amenities",
    )
    .eq("owner_id", owner)
    .eq("status", "Active")
    .order("name");
  const ids = (props ?? []).map((p) => p.id as string);

  // Approximate map pins for the browse map. Coordinates live in latitude/longitude
  // on properties (added by 20260730000000_property_geo.sql). Read them in a
  // separate, best-effort query so the portal still works before that migration is
  // applied (the whole listings query would otherwise fail on the unknown columns).
  const coords: Record<string, { lat: number; lng: number }> = {};
  let geoAvailable = false;
  if (ids.length) {
    const { data: geo, error } = await supabase
      .from("properties")
      .select("id, latitude, longitude")
      .in("id", ids);
    geoAvailable = !error;
    for (const g of geo ?? []) {
      const lat = g.latitude as number | null;
      const lng = g.longitude as number | null;
      if (lat != null && lng != null)
        coords[g.id as string] = { lat, lng };
    }
  }

  // Geocode any property still missing coords (AREA-level, not the exact street),
  // then persist so it's a one-time cost. A per-id jitter separates listings that
  // share a city centroid; ungeocodable properties simply render without a pin.
  if (geoAvailable) {
    await Promise.all(
      (props ?? []).map(async (p) => {
        const id = p.id as string;
        const address = (p.address as string | null) ?? null;
        if (coords[id] || !address) return;
        const hit = await geocodeArea(areaOf(address));
        if (!hit) return;
        coords[id] = hit;
        await supabase
          .from("properties")
          .update({ latitude: hit.lat, longitude: hit.lng })
          .eq("id", id);
      }),
    );
  }

  // Amenities fall back to the binder (appliance names) only when a property has no
  // curated amenities list set on the Listing tab.
  const applAmenities: Record<string, string[]> = {};
  if (ids.length) {
    const { data: appl } = await supabase
      .from("appliances")
      .select("property_id, category, name, brand")
      .eq("owner_id", owner)
      .in("property_id", ids);
    for (const a of appl ?? []) {
      const label = [a.name, a.brand, a.category].filter(Boolean).join(" ");
      if (label) (applAmenities[a.property_id as string] ??= []).push(label);
    }
  }

  // Uploaded photos per property, in display order.
  const photos: Record<string, string[]> = {};
  if (ids.length) {
    const { data: ph } = await supabase
      .from("property_photos")
      .select("property_id, url, sort_order")
      .eq("owner_id", owner)
      .in("property_id", ids)
      .order("sort_order", { ascending: true });
    for (const p of ph ?? [])
      (photos[p.property_id as string] ??= []).push(p.url as string);
  }

  // Booked (occupying) ranges per property so the date picker can block them.
  // Every reservation occupies its dates; only future-relevant ranges (end >=
  // today) matter to a new booking.
  const today = new Date().toISOString().slice(0, 10);
  const ranges: Record<string, { start: string; end: string }[]> = {};
  if (ids.length) {
    const { data: resv } = await supabase
      .from("reservations")
      .select("property_id, check_in, check_out")
      .eq("owner_id", owner)
      .in("property_id", ids)
      .gte("check_out", today);
    for (const r of resv ?? []) {
      (ranges[r.property_id as string] ??= []).push({
        start: r.check_in as string,
        end: r.check_out as string,
      });
    }
  }

  const properties: PortalProperty[] = (props ?? []).map((p) => {
    // Jitter the stored centroid deterministically per-id at render time so
    // same-city pins don't stack (the stored value stays the clean centroid).
    const pin = coords[p.id as string]
      ? jitter(coords[p.id as string], p.id as string)
      : null;
    // Curated amenities (else binder fallback). Always surface "All utilities
    // included" up front, and defensively strip any pest-control mention.
    const base = (
      (p.amenities as string[] | null)?.length
        ? (p.amenities as string[])
        : (applAmenities[p.id as string] ?? [])
    ).filter((a) => !/pest|exterminat/i.test(a));
    const amenities = [
      "All utilities included",
      ...base.filter((a) => a.trim().toLowerCase() !== "all utilities included"),
    ].slice(0, 13);

    return {
      id: p.id as string,
      name: p.name as string,
      location: (p.address as string) ?? null,
      bedrooms: (p.bedrooms as number) ?? null,
      bathrooms: (p.bathrooms as number) ?? null,
      maxGuests: (p.max_guests as number) ?? null,
      monthlyRent: (p.monthly_rent as number) ?? null,
      cleaningFee: (p.cleaning_fee as number) ?? null,
      petFee: (p.pet_fee as number) ?? null,
      checkInTime: (p.check_in_time as string) ?? null,
      checkOutTime: (p.check_out_time as string) ?? null,
      parking: (p.parking_notes as string) ?? null,
      houseRules: (p.house_rules as string) ?? null,
      headline: (p.headline as string) ?? null,
      description: (p.description as string) ?? null,
      photos: photos[p.id as string] ?? [],
      amenities,
      bookedRanges: ranges[p.id as string] ?? [],
      lat: pin?.lat ?? null,
      lng: pin?.lng ?? null,
    };
  });

  // A booking request is a soft hold (no reservation yet) until the operator
  // confirms it into a real reservation. "Requested" while pending; "Confirmed"
  // once a reservation is linked — then the reservation's dates are authoritative.
  let request: PortalData["request"] = null;
  // The most recent request is what the guest is waiting on. Falls back to the
  // lead's own flags for requests submitted before booking_requests existed.
  const { data: latest } = await supabase
    .from("booking_requests")
    .select("status, property_id, check_in, check_out, decline_reason")
    .eq("lead_id", lead.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const requested =
    !!latest ||
    lead.last_ai_action === "booking_request" ||
    !!lead.reservation_id;

  if (requested) {
    let propertyName =
      properties.find(
        (p) => p.id === (latest?.property_id ?? lead.property_id),
      )?.name ?? null;
    let checkIn = (latest?.check_in ?? lead.desired_check_in) as string | null;
    let checkOut = (latest?.check_out ?? lead.desired_check_out) as string | null;

    // Once booked, the reservation's dates are authoritative — the operator may
    // have adjusted them while approving.
    if (lead.reservation_id) {
      const { data: rv } = await supabase
        .from("reservations")
        .select("property_id, check_in, check_out")
        .eq("id", lead.reservation_id)
        .maybeSingle();
      if (rv) {
        propertyName =
          properties.find((p) => p.id === rv.property_id)?.name ?? propertyName;
        checkIn = rv.check_in as string;
        checkOut = rv.check_out as string;
      }
    }

    const status: "Requested" | "Confirmed" | "Declined" =
      lead.reservation_id || latest?.status === "approved"
        ? "Confirmed"
        : latest?.status === "declined"
          ? "Declined"
          : "Requested";

    if (checkIn && checkOut) {
      request = {
        status,
        propertyName,
        checkIn,
        checkOut,
        declineReason:
          status === "Declined"
            ? ((latest?.decline_reason as string | null) ?? null)
            : null,
      };
    }
  }

  return {
    companyName: settings.company_name,
    minStayNights: settings.min_stay_nights ?? null,
    rentDaysBasis: settings.rent_days_basis ?? RENT_DAYS_BASIS,
    guest: {
      name: (lead.guest_name as string) ?? null,
      email: (lead.guest_email as string) ?? null,
      phone: (lead.guest_phone as string) ?? null,
    },
    selectedPropertyId: (lead.property_id as string) ?? null,
    desired: {
      checkIn: (lead.desired_check_in as string) ?? null,
      checkOut: (lead.desired_check_out as string) ?? null,
    },
    request,
    properties,
  };
}

export interface BookingRequestInput {
  propertyId: string;
  checkIn: string;
  checkOut: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  bringingPet?: boolean;
  guests?: number;
}

export async function submitBookingRequest(
  token: string,
  input: BookingRequestInput,
): Promise<{ ok: boolean; error?: string }> {
  const {
    propertyId,
    checkIn,
    checkOut,
    name,
    email,
    phone,
    message,
    bringingPet,
    guests,
  } = input;
  if (!propertyId) return { ok: false, error: "Pick a property." };
  if (!checkIn || !checkOut || Date.parse(checkOut) <= Date.parse(checkIn))
    return { ok: false, error: "Choose a check-out date after check-in." };

  const { data: lead } = await supabase
    .from("leads")
    .select("id, owner_id")
    .eq("portal_token", token)
    .maybeSingle();
  if (!lead) return { ok: false, error: "This link is no longer valid." };
  const owner = lead.owner_id as string;

  const { data: prop } = await supabase
    .from("properties")
    .select("id, name")
    .eq("owner_id", owner)
    .eq("id", propertyId)
    .maybeSingle();
  if (!prop) return { ok: false, error: "That property isn't available." };

  // Reject dates that overlap an existing booking (the picker blocks these too).
  const free = await propertyAvailable(owner, {
    property_id: propertyId,
    desired_check_in: checkIn,
    desired_check_out: checkOut,
  });
  if (free === false)
    return {
      ok: false,
      error: "Those dates are no longer available — please pick different dates.",
    };

  // Soft hold: the request is recorded but no reservation exists, so the dates
  // stay bookable until the operator approves (approveBookingRequest). The
  // structured fields live on booking_requests; the lead is stamped too so the
  // request still surfaces in the pipeline and the "Needs you" panel.
  const reason = `Booking request — ${prop.name}, ${checkIn} → ${checkOut}`;
  const now = new Date().toISOString();

  // Quote with the same engine that will price the reservation, so the number
  // the guest is shown is the number they'll be billed. Pet fee only applies if
  // they actually declared a pet.
  const pricing = await propertyPricing(owner, propertyId);
  const basis = await basisForOwner(owner);
  const quotedTotal = computeReservationTotal(
    {
      monthly_rent: pricing.monthly_rent,
      check_in: checkIn,
      check_out: checkOut,
      cleaning_fee: pricing.cleaning_fee,
      pet_fee: bringingPet ? pricing.pet_fee : 0,
    },
    basis,
  );

  // .select() so we get the new row's id — the Slack Approve button needs
  // something to address, and without this the id never exists in scope.
  const { data: reqRow, error: reqErr } = await supabase
    .from("booking_requests")
    .insert({
      owner_id: owner,
      lead_id: lead.id,
      property_id: propertyId,
      status: "pending",
      check_in: checkIn,
      check_out: checkOut,
      guests: guests && guests > 0 ? guests : null,
      bringing_pet: !!bringingPet,
      message: message.trim() || null,
      guest_name: name.trim() || null,
      guest_email: email.trim() || null,
      guest_phone: phone.trim() || null,
      quoted_total: quotedTotal,
    })
    .select("id")
    .single();
  // The request row IS the submission — if it didn't land, telling the guest
  // "request received" would be a lie.
  if (reqErr) {
    console.error("submitBookingRequest: insert failed:", reqErr.message);
    return { ok: false, error: "Couldn't submit your request. Please try again." };
  }

  const { error: leadErr } = await supabase
    .from("leads")
    .update({
      guest_name: name.trim() || null,
      guest_email: email.trim() || null,
      guest_phone: phone.trim() || null,
      property_id: propertyId,
      desired_check_in: checkIn,
      desired_check_out: checkOut,
      needs_attention: true,
      attention_reason: reason,
      last_ai_action: "booking_request",
      last_activity_at: now,
      // Un-archive. The daily cron archives leads quiet for >14 days, and a
      // guest asking to book is the strongest possible signal they're live —
      // leaving them archived hides the request from the queue, the pipeline
      // and the inbox badge, which is exactly how one went unnoticed.
      archived: false,
      archived_at: null,
    })
    .eq("id", lead.id);
  // Non-fatal: the request itself is saved and will show in the queue. Log
  // loudly rather than swallowing, since the lead's flags are now stale.
  if (leadErr)
    console.error("submitBookingRequest: lead update failed:", leadErr.message);

  await emailOperator(owner, lead.id as string, prop.name as string, checkIn, checkOut, name, free);
  // No conflict flag: submitBookingRequest returns early when the dates are
  // already taken, so a request that reaches here is always on free dates.
  // Dates can go stale later, and that surfaces at approve time instead.
  if (reqRow?.id) {
    await notifySlackBookingRequest(owner, reqRow.id as string);
  }

  await logEvent({
    recordType: "lead",
    recordId: lead.id as string,
    verb: "updated",
    detail: `Booking request — ${prop.name}, ${checkIn} → ${checkOut}`,
    actor: "Tenant",
    ownerId: owner,
  });

  revalidatePath("/");
  revalidatePath(`/leads/${lead.id}`);
  return { ok: true };
}

// Email the operator (their Clerk login address) that a request came in.
//
// Routed through sendAudited so a failure leaves an email_sends row instead of
// disappearing: this notification silently no-op'd for a long time because
// deliverEmail() returns its error rather than throwing, and the old code threw
// the result away. The in-app queue is the reliable signal; this is the nudge.
async function emailOperator(
  owner: string,
  leadId: string,
  propName: string,
  checkIn: string,
  checkOut: string,
  name: string,
  free: boolean | null,
): Promise<void> {
  try {
    const to = await operatorEmail(owner);
    if (!to) return;
    const settings = await loadOwnerSettings(owner);
    const origin = await appOrigin();
    const conflict =
      free === false
        ? "\n\n⚠ These dates overlap an existing booking — review before confirming."
        : "";
    const text = `New booking request from ${name || "a guest"}:\n\n${propName}\n${checkIn} → ${checkOut}${conflict}\n\nReview it:\n${origin}/requests\n\nOr open the lead:\n${origin}/leads/${leadId}\n\n— ${settings.company_name}`;
    await sendAudited({
      ownerId: owner,
      to,
      subject: `New booking request — ${name || "guest"}`,
      body: text,
      settings,
      leadId,
    });
  } catch (e) {
    console.warn("emailOperator failed:", e instanceof Error ? e.message : e);
  }
}
