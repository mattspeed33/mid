"use server";

import { revalidatePath } from "next/cache";
import { logEvent } from "@/actions/events";
import { runApprovalAutomations } from "@/actions/automations";
import { createReservation, updateReservation } from "@/actions/reservations";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { trustedOwner } from "@/lib/trusted-owner";
import { basisForOwner, conflictPayload, findConflict, propertyPricing } from "@/lib/availability";
import { computeReservationTotal, nightsBetween } from "@/lib/pricing";
import { leadForReservationId, loadOwnerSettings } from "@/lib/lead-context";
import { appendLeadMessage } from "@/actions/conversation";
import { sendAudited } from "@/lib/notify";
import type { BookingRequest, ReservationConflict } from "@/lib/types";

// The operator side of a portal booking request: read the queue, edit what the
// guest submitted, then approve it into a reservation or decline it.
//
// Approving is the only thing that creates a reservation — until then the dates
// stay bookable, so two guests can request the same window and the second one
// only fails at approval (surfaced as a conflict, never as a double-booking).

export interface BookingRequestWithContext extends BookingRequest {
  property_name: string;
  nights: number;
  // Live total for the current dates/pet flag, so the UI can show drift from
  // quoted_total instead of silently rebilling the guest.
  current_total: number | null;
}

interface RequestRow extends BookingRequest {
  owner_id: string;
  properties: { name: string } | null;
  leads: { archived: boolean; reservation_id: string | null } | null;
}

const SELECT = "*, properties(name), leads(archived, reservation_id)";

async function withContext(
  owner: string,
  rows: RequestRow[],
): Promise<BookingRequestWithContext[]> {
  if (rows.length === 0) return [];
  const basis = await basisForOwner(owner);
  // One pricing lookup per property, not per request.
  const propertyIds = [...new Set(rows.map((r) => r.property_id))];
  const pricing = new Map(
    await Promise.all(
      propertyIds.map(
        async (id) => [id, await propertyPricing(owner, id)] as const,
      ),
    ),
  );
  return rows.map((r) => {
    const p = pricing.get(r.property_id);
    return {
      ...r,
      property_name: r.properties?.name ?? "Untitled property",
      nights: nightsBetween(r.check_in, r.check_out),
      current_total: p
        ? computeReservationTotal(
            {
              monthly_rent: p.monthly_rent,
              check_in: r.check_in,
              check_out: r.check_out,
              cleaning_fee: p.cleaning_fee,
              // A guest who didn't declare a pet isn't charged the pet fee.
              pet_fee: r.bringing_pet ? p.pet_fee : 0,
            },
            basis,
          )
        : null,
    };
  });
}

// The queue. Pending first (that's the work), then most recently decided.
//
// A pending request shows even when its lead is archived: a guest is waiting on
// an answer, and the daily stale-lead cron archives on inactivity alone, so
// hiding it would silently drop a live request. Only already-answered requests
// are hidden once their lead is archived.
export async function listBookingRequests(): Promise<
  BookingRequestWithContext[]
> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("booking_requests")
    .select(SELECT)
    .eq("owner_id", owner)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as unknown as RequestRow[]).filter(
    (r) => r.status === "pending" || !r.leads?.archived,
  );
  const pending = rows.filter((r) => r.status === "pending");
  const rest = rows.filter((r) => r.status !== "pending");
  return withContext(owner, [...pending, ...rest]);
}

// Requests belonging to one lead, for the request card on the lead detail page.
export async function listRequestsForLead(
  leadId: string,
): Promise<BookingRequestWithContext[]> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("booking_requests")
    .select(SELECT)
    .eq("owner_id", owner)
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return withContext(owner, (data ?? []) as unknown as RequestRow[]);
}

// The request this booking came from, for the reservation's lifecycle checklist.
// Null is a normal answer: manual and iCal-synced reservations never had one.
//
// Not listRequestsForLead — that runs withContext(), a pricing lookup per
// property, to compute a current_total the checklist never shows.
export async function getRequestForReservation(
  reservationId: string,
): Promise<BookingRequest | null> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("booking_requests")
      .select("*")
      .eq("owner_id", owner)
      .eq("reservation_id", reservationId)
      .order("created_at", { ascending: true })
      .limit(1);
    if (error) return null;
    return ((data ?? [])[0] as BookingRequest) ?? null;
  } catch {
    return null;
  }
}

// Sidebar nav badge. Matches what the queue shows for pending — including on
// archived leads — as a head-only count, since this runs on every page load
// from the layout and listBookingRequests() would do a pricing lookup per
// property just to produce a number. Fail-soft to 0.
export async function pendingRequestCount(): Promise<number> {
  try {
    const owner = await currentOwner();
    const { count, error } = await supabase
      .from("booking_requests")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", owner)
      .eq("status", "pending");
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export type UpdateRequestResult =
  | { ok: true }
  | { ok: false; error?: string; conflict?: ReservationConflict };

// Edit a request before deciding on it — the operator can adjust the dates,
// guest count or pet declaration the guest submitted. Date edits are checked
// against existing bookings so you can't edit a request into a double-booking.
export async function updateBookingRequest(
  id: string,
  patch: Partial<
    Pick<
      BookingRequest,
      | "check_in"
      | "check_out"
      | "guests"
      | "bringing_pet"
      | "message"
      | "guest_name"
      | "guest_email"
      | "guest_phone"
    >
  >,
): Promise<UpdateRequestResult> {
  const owner = await currentOwner();
  const { data: cur, error: curErr } = await supabase
    .from("booking_requests")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (curErr) throw new Error(curErr.message);
  if (!cur) return { ok: false, error: "Request not found." };
  if (cur.status !== "pending")
    return { ok: false, error: "This request has already been decided." };

  const merged = { ...(cur as BookingRequest), ...patch };
  if (Date.parse(merged.check_out) <= Date.parse(merged.check_in))
    return { ok: false, error: "Check-out must be after check-in." };

  if ("check_in" in patch || "check_out" in patch) {
    const hit = await findConflict(
      owner,
      merged.property_id,
      merged.check_in,
      merged.check_out,
    );
    if (hit)
      return {
        ok: false,
        conflict: await conflictPayload(
          owner,
          merged.property_id,
          hit,
          merged.check_in,
        ),
      };
  }

  const { error } = await supabase
    .from("booking_requests")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);

  revalidatePath("/requests");
  revalidatePath(`/leads/${cur.lead_id}`);
  return { ok: true };
}

export type ApproveRequestResult =
  | { ok: true; reservationId: string; automationErrors?: string[] }
  | { ok: false; error?: string; conflict?: ReservationConflict };

// Approve → the reservation exists. Mirrors Airbnb: accepting the request *is*
// the booking. Lease and payment links are sent afterwards from the reservation.
export async function approveBookingRequest(
  id: string,
  ownerId?: string,
): Promise<ApproveRequestResult> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
  const { data: req, error: reqErr } = await supabase
    .from("booking_requests")
    .select("*, leads(reservation_id)")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (reqErr) throw new Error(reqErr.message);
  if (!req) return { ok: false, error: "Request not found." };

  const r = req as unknown as BookingRequest & {
    leads: { reservation_id: string | null } | null;
  };
  // Two guards, because approving twice would otherwise create two bookings:
  // the request must still be pending, and its lead must not already be booked.
  if (r.status !== "pending")
    return {
      ok: false,
      error:
        r.status === "approved"
          ? "This request was already approved."
          : `This request was already ${r.status}.`,
    };
  if (r.leads?.reservation_id)
    return {
      ok: false,
      error: "This lead already has a reservation.",
    };

  const created = await createReservation(
    {
      propertyId: r.property_id,
      checkIn: r.check_in,
      checkOut: r.check_out,
      guestName: r.guest_name,
    },
    ownerId,
  );
  // The dates were free when the guest asked; they may not be now.
  if (!created.ok) return { ok: false, conflict: created.conflict };
  const reservationId = created.reservation.id;

  // Carry the parts of the request the reservation didn't get at creation.
  // Zeroing pet_fee for a guest with no pet re-derives total_rent through
  // updateReservation's pricing rule, so they aren't charged for a pet they
  // never declared.
  await updateReservation(
    reservationId,
    {
      guest_email: r.guest_email,
      guests: r.guests,
      bringing_pet: r.bringing_pet,
      ...(r.bringing_pet ? {} : { pet_fee: 0 }),
    },
    ownerId,
  );

  const now = new Date().toISOString();
  const { error: upErr } = await supabase
    .from("booking_requests")
    .update({ status: "approved", reservation_id: reservationId, decided_at: now })
    .eq("owner_id", owner)
    .eq("id", id);
  if (upErr) throw new Error(upErr.message);

  // Link the lead and clear the attention flag the request raised — otherwise
  // the ⚠ banner outlives the thing that caused it.
  await supabase
    .from("leads")
    .update({
      reservation_id: reservationId,
      stage: "signed",
      needs_attention: false,
      attention_reason: null,
      last_ai_action: null,
      last_activity_at: now,
    })
    .eq("owner_id", owner)
    .eq("id", r.lead_id);

  await logEvent({
    ownerId: owner,
    recordType: "lead",
    recordId: r.lead_id,
    verb: "linked",
    detail: "Booking request approved — reservation created",
  });
  await logEvent({
    ownerId: owner,
    recordType: "reservation",
    recordId: reservationId,
    verb: "created",
    detail: "From an approved booking request",
  });

  // Fire any "when a booking request is approved" rules: the payment link, the
  // lease and the guest-details form, delivered by the rule's own template.
  // Wrapped, because a Stripe outage or a missing lease template must never
  // roll back an approval that has already created the reservation.
  const auto = await runApprovalAutomations(owner, reservationId, ownerId).catch((e) => ({
    ran: false,
    emailed: false,
    errors: [e instanceof Error ? e.message : String(e)],
  }));

  // Exactly one confirmation email. The automation's version carries the links,
  // so it wins; with no rule enabled this is byte-for-byte the old behavior.
  if (!auto.emailed) await emailGuestDecision(owner, r, "approved", null);

  revalidatePath("/requests");
  revalidatePath(`/leads/${r.lead_id}`);
  revalidatePath("/reservations");
  revalidatePath("/");
  revalidatePath("/", "layout"); // pending-request badge
  return {
    ok: true,
    reservationId,
    ...(auto.errors.length ? { automationErrors: auto.errors } : {}),
  };
}

// Decline leaves the lead where it is: turning down these dates is not losing
// the lead, and the guest can request a different window from the same portal.
export async function declineBookingRequest(
  id: string,
  reason?: string,
  ownerId?: string,
): Promise<{ ok: boolean; error?: string }> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
  const { data: req, error: reqErr } = await supabase
    .from("booking_requests")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (reqErr) throw new Error(reqErr.message);
  if (!req) return { ok: false, error: "Request not found." };
  const r = req as BookingRequest;
  if (r.status !== "pending")
    return { ok: false, error: `This request was already ${r.status}.` };

  const trimmed = reason?.trim() || null;
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("booking_requests")
    .update({ status: "declined", decline_reason: trimmed, decided_at: now })
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);

  await supabase
    .from("leads")
    .update({
      needs_attention: false,
      attention_reason: null,
      last_ai_action: null,
      last_activity_at: now,
    })
    .eq("owner_id", owner)
    .eq("id", r.lead_id);

  await logEvent({
    ownerId: owner,
    recordType: "lead",
    recordId: r.lead_id,
    verb: "updated",
    detail: trimmed ? `Booking request declined — ${trimmed}` : "Booking request declined",
  });

  await emailGuestDecision(owner, r, "declined", trimmed);

  revalidatePath("/requests");
  revalidatePath(`/leads/${r.lead_id}`);
  revalidatePath("/");
  revalidatePath("/", "layout");
  return { ok: true };
}

// Tell the guest what happened. Best-effort and audited: a send failure leaves
// an email_sends row rather than vanishing, and never rolls back the decision.
async function emailGuestDecision(
  owner: string,
  r: BookingRequest,
  outcome: "approved" | "declined",
  reason: string | null,
): Promise<void> {
  if (!r.guest_email) return;
  try {
    const settings = await loadOwnerSettings(owner);
    const stay = `${r.check_in} → ${r.check_out}`;
    const body =
      outcome === "approved"
        ? `Good news ${r.guest_name || "there"} — your booking request is confirmed.\n\n${stay}\n\nYour host will follow up with the lease and payment details.\n\n— ${settings.company_name}`
        : `Hi ${r.guest_name || "there"} — unfortunately your booking request for ${stay} can't be accepted.${reason ? `\n\n${reason}` : ""}\n\nYou're welcome to request different dates.\n\n— ${settings.company_name}`;
    const res = await sendAudited({
      ownerId: owner,
      to: r.guest_email,
      subject:
        outcome === "approved"
          ? "Your booking is confirmed"
          : "About your booking request",
      body,
      settings,
      leadId: r.lead_id,
      reservationId: r.reservation_id,
    });

    // Put it in the thread. The guest received this, so the operator has to be
    // able to see it where they see everything else the guest received —
    // otherwise approving a request looks like it did nothing.
    const threadId =
      r.lead_id ??
      (r.reservation_id
        ? (await leadForReservationId(owner, r.reservation_id))?.id ?? null
        : null);
    if (threadId) {
      await appendLeadMessage(owner, threadId, "out", body, {
        aiGenerated: false,
        posted: res.ok,
        channel: "email",
      });
    }
  } catch (e) {
    console.warn("emailGuestDecision failed:", e instanceof Error ? e.message : e);
  }
}
