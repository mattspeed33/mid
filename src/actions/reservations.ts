"use server";

import { revalidatePath } from "next/cache";
import { logEvent, logPatch } from "@/actions/events";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { trustedOwner } from "@/lib/trusted-owner";
import { fetchFeed } from "@/lib/ical";
import { computeReservationTotal } from "@/lib/pricing";
import {
  basisForOwner,
  conflictPayload,
  findConflict,
  propertyPricing,
} from "@/lib/availability";
import { getSettings } from "@/actions/settings";
import type {
  IcalFeed,
  Platform,
  Reservation,
  ReservationConflict,
} from "@/lib/types";

// Fields whose change re-derives total_rent (unless the user has overridden it).
const PRICING_INPUTS = [
  "check_in",
  "check_out",
  "monthly_rent",
  "cleaning_fee",
  "pet_fee",
] as const;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface ReservationFilters {
  propertyId?: string;
  platform?: Platform;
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
  ownerId?: string,
): Promise<CreateReservationResult> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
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
  // basisForOwner, not getSettings(): getSettings() is session-scoped and
  // fail-softs to DEFAULT_SETTINGS, so a session-less create would silently
  // price at the default 30.5-day basis instead of this owner's.
  const basis = await basisForOwner(owner);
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
    ownerId: owner,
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
  ownerId?: string,
): Promise<UpdateReservationResult> {
  // Keep total_rent in sync with the pricing inputs. A manual total edit marks
  // the reservation custom (stops auto-sync); clearing that flag re-derives it.
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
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
      // Owner-explicit for the same reason as createReservation above.
      const basis = await basisForOwner(owner);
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

  // The guest's email lives in two places: here, and on the conversation thread
  // that actually addresses the outbound mail (deliverLeadReply reads
  // leads.guest_email). Correcting it on the booking has to reach the thread, or
  // the operator fixes a typo in the field they can see and every later message
  // still goes to the address they just replaced.
  //
  // Every thread on this booking, not just the primary: sends made before the
  // paths converged left forked leads behind, and a stale address on any of them
  // is a message to the wrong inbox.
  if ("guest_email" in patch) {
    const { error: leadErr } = await supabase
      .from("leads")
      .update({ guest_email: patch.guest_email ?? null })
      .eq("owner_id", owner)
      .eq("reservation_id", id);
    // Non-fatal: the booking edit itself succeeded, and failing it here would
    // roll back nothing while telling the operator their save didn't work.
    if (leadErr) console.warn("guest_email lead sync failed:", leadErr.message);
  }

  await logPatch("reservation", id, patch, "You", owner);
  revalidatePath("/reservations");
  revalidatePath(`/reservations/${id}`);
  revalidatePath("/calendar");
  revalidatePath("/");
  revalidatePath("/inbox");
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
// updates only check_in/check_out (and re-prorated total), never
// guest_name/total_rent/notes.
async function processFeed(
  feed: IcalFeed,
  owner: string,
  basis: number,
  result: SyncResult,
): Promise<void> {
  const events = await fetchFeed(feed.url);
  const uids = events.map((e) => e.uid);
  const pricing = await propertyPricing(owner, feed.property_id);

  const { data: existingRows } = await supabase
    .from("reservations")
    .select(
      "id, external_uid, check_in, check_out, monthly_rent, cleaning_fee, pet_fee, rent_is_custom",
    )
    .eq("owner_id", owner)
    .eq("property_id", feed.property_id)
    .in("external_uid", uids.length ? uids : ["__none__"]);
  const byUid = new Map(
    (existingRows ?? []).map((r) => [r.external_uid as string, r]),
  );

  const toInsert: Record<string, unknown>[] = [];
  for (const ev of events) {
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
      if (ex.check_in !== ev.start || ex.check_out !== ev.end) {
        // Dates moved: re-prorate the total for the new window unless overridden.
        const update: Record<string, unknown> = {
          check_in: ev.start,
          check_out: ev.end,
        };
        if (!ex.rent_is_custom) {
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
  let fq = supabase.from("ical_feeds").select("*").eq("owner_id", owner);
  if (propertyId) fq = fq.eq("property_id", propertyId);
  const { data: feedRows, error: fe } = await fq;
  if (fe) throw new Error(fe.message);
  const feeds = (feedRows ?? []) as IcalFeed[];

  const basis = (await getSettings()).rent_days_basis;
  const result: SyncResult = { added: 0, updated: 0, conflicts: 0, feeds: feeds.length, errors: [] };

  for (const feed of feeds) {
    try {
      await processFeed(feed, owner, basis, result);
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
      await processFeed(feed, feed.owner_id, basis, result);
    } catch (e) {
      result.errors.push(
        `${feed.platform} feed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return result;
}
