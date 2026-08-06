import "server-only";
import { supabase } from "@/lib/supabase";
import { RENT_DAYS_BASIS } from "@/lib/pricing";
import type { ReservationConflict } from "@/lib/types";

// Availability + pricing lookups shared by the reservation actions and the
// booking-request actions. Kept in lib/ rather than exported from a "use server"
// module: every export of an action file is reachable by direct POST, and these
// are internal helpers, not endpoints. One implementation of the overlap rule
// also means approve-a-request and create-a-reservation can never drift apart.

export interface ConflictRow {
  id: string;
  guest_name: string | null;
  check_in: string;
  check_out: string;
}

// The property's current pricing, snapshotted onto a reservation at booking so
// later property edits don't retroactively change a booked stay.
export async function propertyPricing(owner: string, propertyId: string) {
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

// rent_days_basis for an owner without a session (used by the cron sync and the
// public portal, neither of which can call getSettings()/currentOwner()).
export async function basisForOwner(owner: string): Promise<number> {
  const { data } = await supabase
    .from("settings")
    .select("rent_days_basis")
    .eq("owner_id", owner)
    .maybeSingle();
  return (data?.rent_days_basis as number | null) ?? RENT_DAYS_BASIS;
}

// First existing reservation on this property whose stay overlaps [checkIn,
// checkOut), or null. check_out is exclusive, so back-to-back stays (one's
// checkout == the other's check-in) do NOT overlap. excludeId skips the row
// being edited / re-synced so it never conflicts with itself.
export async function findConflict(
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
export async function nextFreeFrom(
  owner: string,
  propertyId: string,
  fromDate: string,
): Promise<string> {
  const { data } = await supabase
    .from("reservations")
    .select("check_in, check_out")
    .eq("owner_id", owner)
    .eq("property_id", propertyId)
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
export async function conflictPayload(
  owner: string,
  propertyId: string,
  hit: ConflictRow,
  fromDate: string,
): Promise<ReservationConflict> {
  const next_free = await nextFreeFrom(owner, propertyId, fromDate);
  return { ...hit, next_free };
}
