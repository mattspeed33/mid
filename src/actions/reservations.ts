"use server";

import { revalidatePath } from "next/cache";
import { logEvent, logPatch } from "@/actions/events";
import { supabase } from "@/lib/supabase";
import { fetchFeed, statusFromDates } from "@/lib/ical";
import { computeReservationTotal } from "@/lib/pricing";
import { getSettings } from "@/actions/settings";
import type {
  IcalFeed,
  Platform,
  Reservation,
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

async function propertyPricing(propertyId: string) {
  const { data } = await supabase
    .from("properties")
    .select("monthly_rent, cleaning_fee, pet_fee")
    .eq("id", propertyId)
    .maybeSingle();
  return {
    monthly_rent: (data?.monthly_rent as number | null) ?? null,
    cleaning_fee: (data?.cleaning_fee as number | null) ?? null,
    pet_fee: (data?.pet_fee as number | null) ?? null,
  };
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

export interface ReservationFilters {
  propertyId?: string;
  platform?: Platform;
  status?: ReservationStatus;
  from?: string;
  to?: string;
}

export async function listReservations(
  filters: ReservationFilters = {},
): Promise<Reservation[]> {
  let q = supabase.from("reservations").select("*");
  if (filters.propertyId) q = q.eq("property_id", filters.propertyId);
  if (filters.platform) q = q.eq("platform", filters.platform);
  if (filters.status) q = q.eq("status", filters.status);
  // Overlap with [from, to]: check_out >= from AND check_in <= to.
  if (filters.from) q = q.gte("check_out", filters.from);
  if (filters.to) q = q.lte("check_in", filters.to);
  const { data, error } = await q.order("check_in", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Reservation[];
}

export async function getReservation(id: string): Promise<Reservation | null> {
  const { data, error } = await supabase
    .from("reservations")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Reservation) ?? null;
}

// Creates a manual reservation for the given property, defaulting to today →
// tomorrow. An optional startDate (YYYY-MM-DD) lets the calendar prefill the
// clicked day; checkout is one night later. The detail page handles the rest
// via inline editing.
export async function createReservation(
  propertyId: string,
  startDate?: string,
): Promise<Reservation> {
  const checkIn = startDate ?? todayIso();
  const checkOut = new Date(Date.parse(`${checkIn}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  // Snapshot the property's pricing at booking and derive the prorated total.
  const pricing = await propertyPricing(propertyId);
  const basis = (await getSettings()).rent_days_basis;
  const total_rent = computeReservationTotal(
    { ...pricing, check_in: checkIn, check_out: checkOut },
    basis,
  );
  const { data, error } = await supabase
    .from("reservations")
    .insert({
      property_id: propertyId,
      platform: "Direct",
      check_in: checkIn,
      check_out: checkOut,
      status: "Confirmed",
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
  return data as Reservation;
}

export async function updateReservation(
  id: string,
  patch: Partial<Omit<Reservation, "id" | "created_at" | "updated_at">>,
): Promise<Reservation> {
  // Keep total_rent in sync with the pricing inputs. A manual total edit marks
  // the reservation custom (stops auto-sync); clearing that flag re-derives it.
  const finalPatch: Record<string, unknown> = { ...patch };
  const { data: cur } = await supabase
    .from("reservations")
    .select("monthly_rent, cleaning_fee, pet_fee, check_in, check_out, rent_is_custom")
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
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await logPatch("reservation", id, patch);
  revalidatePath("/reservations");
  revalidatePath(`/reservations/${id}`);
  revalidatePath("/calendar");
  revalidatePath("/");
  return data as Reservation;
}

export async function deleteReservation(id: string): Promise<void> {
  const { error } = await supabase.from("reservations").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/reservations");
  revalidatePath("/calendar");
}

export interface SyncResult {
  added: number;
  updated: number;
  feeds: number;
  errors: string[];
}

// Pulls every iCal feed (optionally for one property), upserting reservations
// by (property_id, external_uid). Inserts new date blocks; on existing rows
// updates only check_in/check_out/status, never guest_name/total_rent/notes.
// Manual statuses (Inquiry/Cancelled) are preserved.
export async function syncFeeds(propertyId?: string): Promise<SyncResult> {
  const today = todayIso();
  let fq = supabase.from("ical_feeds").select("*");
  if (propertyId) fq = fq.eq("property_id", propertyId);
  const { data: feedRows, error: fe } = await fq;
  if (fe) throw new Error(fe.message);
  const feeds = (feedRows ?? []) as IcalFeed[];

  const basis = (await getSettings()).rent_days_basis;

  const result: SyncResult = {
    added: 0,
    updated: 0,
    feeds: feeds.length,
    errors: [],
  };

  for (const feed of feeds) {
    try {
      const events = await fetchFeed(feed.url);
      const uids = events.map((e) => e.uid);
      const pricing = await propertyPricing(feed.property_id);

      const { data: existingRows } = await supabase
        .from("reservations")
        .select(
          "id, external_uid, check_in, check_out, status, monthly_rent, cleaning_fee, pet_fee, rent_is_custom",
        )
        .eq("property_id", feed.property_id)
        .in("external_uid", uids.length ? uids : ["__none__"]);
      const byUid = new Map(
        (existingRows ?? []).map((r) => [r.external_uid as string, r]),
      );

      const toInsert: Record<string, unknown>[] = [];
      for (const ev of events) {
        const derived = statusFromDates(ev.start, ev.end, today);
        const ex = byUid.get(ev.uid);
        if (!ex) {
          toInsert.push({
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
              .eq("id", ex.id);
            if (ue) throw new Error(ue.message);
            await logEvent({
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
        .eq("id", feed.id);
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
