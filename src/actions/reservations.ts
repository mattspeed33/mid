"use server";

import { revalidatePath } from "next/cache";
import { logEvent, logPatch } from "@/actions/events";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { fetchFeed, statusFromDates } from "@/lib/ical";
import { computeReservationTotal, RENT_DAYS_BASIS } from "@/lib/pricing";
import { getSettings } from "@/actions/settings";
import type {
  IcalFeed,
  Platform,
  Reservation,
  ReservationConflict,
  ReservationStatus,
} from "@/lib/types";

// Fields whose change re-derives total_rent (unless the user has overridden it).
const PRICING_INPUTS = [
  "check_in",
  "check_out",
  "monthly_rent",
  "cleaning_fee",
  "pet_fee",
] as const;

async function propertyPricing(owner: string, propertyId: string) {
  const { data } = await supabase
    .from("properties")
    .select("monthly_rent, cleaning_fee, pet_fee")
    .eq("owner_id", owner)
    .eq("id", propertyId)
    .maybeSingle();
  return {
    monthly_rent: (data?.monthly_rent as number | null) ?? null,
    cleaning_fee: (data?.cleaning_fee as number | null) ?? null,
    pet_fee: (data?.pet_fee as number | null) ?? null,
  };
}

// rent_days_basis for an owner without a session (used by the cron sync, which
// can't call getSettings()/currentOwner()). Falls back to the default.
async function basisForOwner(owner: string): Promise<number> {
  const { data } = await supabase
    .from("settings")
    .select("rent_days_basis")
    .eq("owner_id", owner)
    .maybeSingle();
  return (data?.rent_days_basis as number | null) ?? RENT_DAYS_BASIS;
}

// Statuses that iCal sync is allowed to overwrite (date-derived). Manual states
// (Inquiry, Cancelled) are preserved across re-syncs.
const AUTO_STATUSES = new Set<ReservationStatus>([
  "Confirmed",
  "Active",
  "Completed",
]);

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// Statuses that occupy the unit and therefore block an overlapping booking.
// Inquiry/Cancelled never block (mirrors COUNTED in lib/rollups.ts).
const OCCUPYING: ReservationStatus[] = ["Confirmed", "Active", "Completed"];

interface ConflictRow {
  id: string;
  guest_name: string | null;
  check_in: string;
  check_out: string;
}

// First existing reservation on this property whose stay overlaps [checkIn,
// checkOut), or null. check_out is exclusive, so back-to-back stays (one's
// checkout == the other's check-in) do NOT overlap. excludeId skips the row
// being edited / re-synced so it never conflicts with itself.
async function findConflict(
  owner: string,
  propertyId: string,
  checkIn: string,
  checkOut: string,
  excludeId?: string,
): Promise<ConflictRow | null> {
  let q = supabase
    .from("reservations")
    .select("id, guest_name, check_in, check_out")
    .eq("owner_id", owner)
    .eq("property_id", propertyId)
    .in("status", OCCUPYING)
    .lt("check_in", checkOut) // existing starts before the new stay ends
    .gt("check_out", checkIn) // existing ends after the new stay starts
    .limit(1);
  if (excludeId) q = q.neq("id", excludeId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data?.[0] as ConflictRow) ?? null;
}

// Earliest date on/after `fromDate` that this property is NOT occupied. Walks the
// contiguous block of bookings covering fromDate and returns where it opens up.
// ISO YYYY-MM-DD compares lexicographically, so string ordering is chronological.
async function nextFreeFrom(
  owner: string,
  propertyId: string,
  fromDate: string,
): Promise<string> {
  const { data } = await supabase
    .from("reservations")
    .select("check_in, check_out")
    .eq("owner_id", owner)
    .eq("property_id", propertyId)
    .in("status", OCCUPYING)
    .gt("check_out", fromDate) // only stays still active on/after fromDate matter
    .order("check_in", { ascending: true });
  let cursor = fromDate;
  for (const b of (data ?? []) as { check_in: string; check_out: string }[]) {
    if (b.check_in > cursor) break; // gap before this booking — cursor is free
    if (b.check_out > cursor) cursor = b.check_out; // covered — jump past it
  }
  return cursor;
}

// Build the client-facing conflict payload (the overlapping stay + next free date).
async function conflictPayload(
  owner: string,
  propertyId: string,
  hit: ConflictRow,
  fromDate: string,
): Promise<ReservationConflict> {
  const next_free = await nextFreeFrom(owner, propertyId, fromDate);
  return { ...hit, next_free };
}

export interface ReservationFilters {
  propertyId?: string;
  platform?: Platform;
  status?: ReservationStatus;
  when?: "past" | "present" | "future";
  from?: string;
  to?: string;
}

export async function listReservations(
  filters: ReservationFilters = {},
): Promise<Reservation[]> {
  const owner = await currentOwner();
  let q = supabase.from("reservations").select("*").eq("owner_id", owner);
  if (filters.propertyId) q = q.eq("property_id", filters.propertyId);
  if (filters.platform) q = q.eq("platform", filters.platform);
  if (filters.status) q = q.eq("status", filters.status);
  // Time relative to today (check_out is exclusive, so a stay ending today is
  // already past): past = ended, present = occupied now, future = not started.
  if (filters.when) {
    const today = todayIso();
    if (filters.when === "past") q = q.lte("check_out", today);
    else if (filters.when === "present")
      q = q.lte("check_in", today).gt("check_out", today);
    else if (filters.when === "future") q = q.gt("check_in", today);
  }
  // Overlap with [from, to]: check_out >= from AND check_in <= to.
  if (filters.from) q = q.gte("check_out", filters.from);
  if (filters.to) q = q.lte("check_in", filters.to);
  const { data, error } = await q.order("check_in", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Reservation[];
}

export interface FailedPayment {
  id: string;
  guest_name: string | null;
  property_id: string;
  check_in: string;
  check_out: string;
}

// Reservations whose latest Stripe charge failed (feeds the dashboard alert).
// Fail-soft → [] before the payment_status column is migrated.
export async function listFailedPayments(): Promise<FailedPayment[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("reservations")
      .select("id, guest_name, property_id, check_in, check_out")
      .eq("owner_id", owner)
      .eq("payment_status", "failed")
      .neq("status", "Cancelled")
      .order("check_in", { ascending: true });
    if (error) return [];
    return (data ?? []) as FailedPayment[];
  } catch {
    return [];
  }
}

export async function getReservation(id: string): Promise<Reservation | null> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Reservation) ?? null;
}

// Creates a manual reservation for the given property, defaulting to today →
// tomorrow. An optional startDate (YYYY-MM-DD) lets the calendar prefill the
// clicked day; checkout is one night later. The detail page handles the rest
// via inline editing.
export type CreateReservationResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; conflict: ReservationConflict };

export interface CreateReservationInput {
  propertyId: string;
  checkIn: string; // ISO date — caller supplies real dates (never assume today)
  checkOut: string; // ISO date, exclusive
  guestName?: string | null;
}

export async function createReservation(
  input: CreateReservationInput,
): Promise<CreateReservationResult> {
  const owner = await currentOwner();
  const { propertyId, checkIn, checkOut } = input;
  if (!checkIn || !checkOut || Date.parse(checkOut) <= Date.parse(checkIn)) {
    throw new Error("Check-out must be after check-in.");
  }
  // Refuse to double-book: this property must be free for the requested stay.
  const hit = await findConflict(owner, propertyId, checkIn, checkOut);
  if (hit) {
    return {
      ok: false,
      conflict: await conflictPayload(owner, propertyId, hit, checkIn),
    };
  }
  // Snapshot the property's pricing at booking and derive the prorated total.
  const pricing = await propertyPricing(owner, propertyId);
  const basis = (await getSettings()).rent_days_basis;
  const total_rent = computeReservationTotal(
    { ...pricing, check_in: checkIn, check_out: checkOut },
    basis,
  );
  const { data, error } = await supabase
    .from("reservations")
    .insert({
      owner_id: owner,
      property_id: propertyId,
      platform: "Direct",
      check_in: checkIn,
      check_out: checkOut,
      status: "Confirmed",
      guest_name: input.guestName?.trim() || null,
      monthly_rent: pricing.monthly_rent,
      cleaning_fee: pricing.cleaning_fee,
      pet_fee: pricing.pet_fee,
      total_rent,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await logEvent({
    recordType: "reservation",
    recordId: data.id,
    verb: "created",
    detail: "Created reservation",
  });
  revalidatePath("/reservations");
  revalidatePath("/calendar");
  return { ok: true, reservation: data as Reservation };
}

export type UpdateReservationResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; conflict: ReservationConflict };

export async function updateReservation(
  id: string,
  patch: Partial<Omit<Reservation, "id" | "created_at" | "updated_at">>,
): Promise<UpdateReservationResult> {
  // Keep total_rent in sync with the pricing inputs. A manual total edit marks
  // the reservation custom (stops auto-sync); clearing that flag re-derives it.
  const owner = await currentOwner();
  const finalPatch: Record<string, unknown> = { ...patch };
  const { data: cur } = await supabase
    .from("reservations")
    .select(
      "property_id, monthly_rent, cleaning_fee, pet_fee, check_in, check_out, rent_is_custom",
    )
    .eq("owner_id", owner)
    .eq("id", id)
    .maybeSingle();
  if (cur) {
    const merged = { ...cur, ...patch } as {
      monthly_rent: number | null;
      cleaning_fee: number | null;
      pet_fee: number | null;
      check_in: string;
      check_out: string;
      rent_is_custom: boolean;
    };
    // A date change must not double-book the property (excluding this row).
    if ("check_in" in patch || "check_out" in patch) {
      const propertyId = cur.property_id as string;
      const hit = await findConflict(
        owner,
        propertyId,
        merged.check_in,
        merged.check_out,
        id,
      );
      if (hit) {
        return {
          ok: false,
          conflict: await conflictPayload(
            owner,
            propertyId,
            hit,
            merged.check_in,
          ),
        };
      }
    }
    const needsRecompute =
      ("total_rent" in patch === false &&
        (patch.rent_is_custom === false ||
          (PRICING_INPUTS.some((k) => k in patch) && !merged.rent_is_custom)));
    if ("total_rent" in patch) {
      finalPatch.rent_is_custom = true; // explicit override
    } else if (needsRecompute) {
      const basis = (await getSettings()).rent_days_basis;
      finalPatch.total_rent = computeReservationTotal(merged, basis);
    }
  }

  const { data, error } = await supabase
    .from("reservations")
    .update(finalPatch)
    .eq("owner_id", owner)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await logPatch("reservation", id, patch);
  revalidatePath("/reservations");
  revalidatePath(`/reservations/${id}`);
  revalidatePath("/calendar");
  revalidatePath("/");
  return { ok: true, reservation: data as Reservation };
}

export async function deleteReservation(id: string): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("reservations")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/reservations");
  revalidatePath("/calendar");
}

export interface SyncResult {
  added: number;
  updated: number;
  conflicts: number; // events skipped because they overlap an existing booking
  feeds: number;
  errors: string[];
}

// Process one feed for its owner: upsert reservations by (property_id,
// external_uid), scoped to owner. Inserts new date blocks; on existing rows
// updates only check_in/check_out/status, never guest_name/total_rent/notes.
// Manual statuses (Inquiry/Cancelled) are preserved.
async function processFeed(
  feed: IcalFeed,
  owner: string,
  basis: number,
  today: string,
  result: SyncResult,
): Promise<void> {
  const events = await fetchFeed(feed.url);
  const uids = events.map((e) => e.uid);
  const pricing = await propertyPricing(owner, feed.property_id);

  const { data: existingRows } = await supabase
    .from("reservations")
    .select(
      "id, external_uid, check_in, check_out, status, monthly_rent, cleaning_fee, pet_fee, rent_is_custom",
    )
    .eq("owner_id", owner)
    .eq("property_id", feed.property_id)
    .in("external_uid", uids.length ? uids : ["__none__"]);
  const byUid = new Map(
    (existingRows ?? []).map((r) => [r.external_uid as string, r]),
  );

  const toInsert: Record<string, unknown>[] = [];
  for (const ev of events) {
    const derived = statusFromDates(ev.start, ev.end, today);
    const ex = byUid.get(ev.uid);
    // Never let a synced event double-book the unit (excluding its own row).
    const conflict = await findConflict(
      owner,
      feed.property_id,
      ev.start,
      ev.end,
      ex?.id as string | undefined,
    );
    if (conflict) {
      result.conflicts += 1;
      continue;
    }
    if (!ex) {
      toInsert.push({
        owner_id: owner,
        property_id: feed.property_id,
        platform: feed.platform,
        check_in: ev.start,
        check_out: ev.end,
        status: derived,
        external_uid: ev.uid,
        feed_id: feed.id,
        monthly_rent: pricing.monthly_rent,
        cleaning_fee: pricing.cleaning_fee,
        pet_fee: pricing.pet_fee,
        total_rent: computeReservationTotal(
          { ...pricing, check_in: ev.start, check_out: ev.end },
          basis,
        ),
      });
    } else {
      const nextStatus = AUTO_STATUSES.has(ex.status as ReservationStatus)
        ? derived
        : (ex.status as ReservationStatus);
      if (
        ex.check_in !== ev.start ||
        ex.check_out !== ev.end ||
        ex.status !== nextStatus
      ) {
        // Re-prorate the total for the new dates unless overridden.
        const datesChanged =
          ex.check_in !== ev.start || ex.check_out !== ev.end;
        const update: Record<string, unknown> = {
          check_in: ev.start,
          check_out: ev.end,
          status: nextStatus,
        };
        if (datesChanged && !ex.rent_is_custom) {
          update.total_rent = computeReservationTotal(
            {
              monthly_rent: ex.monthly_rent as number | null,
              cleaning_fee: ex.cleaning_fee as number | null,
              pet_fee: ex.pet_fee as number | null,
              check_in: ev.start,
              check_out: ev.end,
            },
            basis,
          );
        }
        const { error: ue } = await supabase
          .from("reservations")
          .update(update)
          .eq("owner_id", owner)
          .eq("id", ex.id);
        if (ue) throw new Error(ue.message);
        await logEvent({
          ownerId: owner,
          recordType: "reservation",
          recordId: ex.id as string,
          verb: "synced",
          detail: "Updated from iCal feed",
          actor: "iCal sync",
        });
        result.updated += 1;
      }
    }
  }

  if (toInsert.length) {
    const { data: inserted, error: ie } = await supabase
      .from("reservations")
      .insert(toInsert)
      .select("id");
    if (ie) throw new Error(ie.message);
    await Promise.all(
      (inserted ?? []).map((row) =>
        logEvent({
          ownerId: owner,
          recordType: "reservation",
          recordId: row.id as string,
          verb: "synced",
          detail: "Added from iCal feed",
          actor: "iCal sync",
        }),
      ),
    );
    result.added += toInsert.length;
  }

  await supabase
    .from("ical_feeds")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("owner_id", owner)
    .eq("id", feed.id);
}

// UI sync for the signed-in owner (optionally one property).
export async function syncFeeds(propertyId?: string): Promise<SyncResult> {
  const owner = await currentOwner();
  const today = todayIso();
  let fq = supabase.from("ical_feeds").select("*").eq("owner_id", owner);
  if (propertyId) fq = fq.eq("property_id", propertyId);
  const { data: feedRows, error: fe } = await fq;
  if (fe) throw new Error(fe.message);
  const feeds = (feedRows ?? []) as IcalFeed[];

  const basis = (await getSettings()).rent_days_basis;
  const result: SyncResult = { added: 0, updated: 0, conflicts: 0, feeds: feeds.length, errors: [] };

  for (const feed of feeds) {
    try {
      await processFeed(feed, owner, basis, today, result);
    } catch (e) {
      result.errors.push(
        `${feed.platform} feed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  revalidatePath("/reservations");
  revalidatePath("/calendar");
  revalidatePath("/");
  return result;
}

// Cron sync across ALL owners (no session). Each feed is processed under its own
// owner_id, with that owner's day basis.
export async function syncAllFeeds(): Promise<SyncResult> {
  const today = todayIso();
  const { data: feedRows, error: fe } = await supabase
    .from("ical_feeds")
    .select("*");
  if (fe) throw new Error(fe.message);
  const feeds = (feedRows ?? []) as IcalFeed[];

  const basisCache = new Map<string, number>();
  const result: SyncResult = { added: 0, updated: 0, conflicts: 0, feeds: feeds.length, errors: [] };

  for (const feed of feeds) {
    try {
      let basis = basisCache.get(feed.owner_id);
      if (basis === undefined) {
        basis = await basisForOwner(feed.owner_id);
        basisCache.set(feed.owner_id, basis);
      }
      await processFeed(feed, feed.owner_id, basis, today, result);
    } catch (e) {
      result.errors.push(
        `${feed.platform} feed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return result;
}
