"use server";

import { revalidatePath } from "next/cache";
import { logEvent } from "@/actions/events";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import type { Turnover, TurnoverStatus } from "@/lib/types";

// Working window: how far back an unfinished turnover still shows, and how far
// ahead an upcoming checkout gets a row created for it.
const WINDOW_PAST_DAYS = 14;
const WINDOW_FUTURE_DAYS = 21;
// Completed/skipped turnovers confirm briefly, then age out of the queue.
const DECAY_DAYS = 3;

function isoDaysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

export interface TurnoverWithContext extends Turnover {
  property_name: string;
  property_address: string | null;
  guest_name: string | null; // the departing guest
  check_out: string;
  gap_nights: number | null; // null = no upcoming booking found for this property
  next_guest_name: string | null;
}

interface ReservationRow {
  id: string;
  property_id: string;
  guest_name: string | null;
  check_in: string;
  check_out: string;
  properties: { name: string; address: string | null } | null;
}

// The core queue: every checkout in the working window, lazily backed by a
// turnovers row (created on first read, same shape as getSettings()'s
// fail-soft + updateSettings()'s upsert). Rows for reservations outside the
// window are simply never created — nothing to backfill.
export async function listTurnovers(): Promise<TurnoverWithContext[]> {
  const owner = await currentOwner();
  const from = isoDaysFromNow(-WINDOW_PAST_DAYS);
  const to = isoDaysFromNow(WINDOW_FUTURE_DAYS);

  const { data: resData, error: resErr } = await supabase
    .from("reservations")
    .select(
      "id, property_id, guest_name, check_in, check_out, properties(name, address)",
    )
    .eq("owner_id", owner)
    .gte("check_out", from)
    .lte("check_out", to)
    .order("check_out", { ascending: true });
  if (resErr) throw new Error(resErr.message);
  const reservations = (resData ?? []) as unknown as ReservationRow[];
  if (reservations.length === 0) return [];

  const reservationIds = reservations.map((r) => r.id);
  const propertyIds = [...new Set(reservations.map((r) => r.property_id))];

  const { data: existingRows, error: exErr } = await supabase
    .from("turnovers")
    .select("*")
    .eq("owner_id", owner)
    .in("reservation_id", reservationIds);
  if (exErr) throw new Error(exErr.message);
  let byReservation = new Map(
    (existingRows ?? []).map((t) => [t.reservation_id as string, t as Turnover]),
  );

  const missing = reservations.filter((r) => !byReservation.has(r.id));
  if (missing.length > 0) {
    const { data: propDefaults } = await supabase
      .from("properties")
      .select("id, cleaner_name, cleaner_phone")
      .eq("owner_id", owner)
      .in("id", propertyIds);
    const defaultsByProperty = new Map(
      (propDefaults ?? []).map((p) => [p.id as string, p]),
    );
    // ignoreDuplicates so a concurrent request (e.g. the layout's badge count
    // racing this page's own load) never trips the reservation_id unique
    // constraint — whichever call gets there first wins, and both re-fetch.
    const { error: insErr } = await supabase.from("turnovers").upsert(
      missing.map((r) => {
        const d = defaultsByProperty.get(r.property_id);
        return {
          owner_id: owner,
          reservation_id: r.id,
          property_id: r.property_id,
          status: "needed" as TurnoverStatus,
          cleaner_name: (d?.cleaner_name as string | null) ?? null,
          cleaner_phone: (d?.cleaner_phone as string | null) ?? null,
        };
      }),
      { onConflict: "reservation_id", ignoreDuplicates: true },
    );
    if (insErr) throw new Error(insErr.message);

    const { data: refetched, error: refErr } = await supabase
      .from("turnovers")
      .select("*")
      .eq("owner_id", owner)
      .in("reservation_id", reservationIds);
    if (refErr) throw new Error(refErr.message);
    byReservation = new Map(
      (refetched ?? []).map((t) => [t.reservation_id as string, t as Turnover]),
    );
  }

  // Next check-in per property, so each checkout can report the gap until the
  // next guest arrives. ISO date strings compare lexicographically, so a
  // simple >= filter on already-sorted rows finds the first match per property.
  const { data: futureRows } = await supabase
    .from("reservations")
    .select("property_id, guest_name, check_in")
    .eq("owner_id", owner)
    .in("property_id", propertyIds)
    .gte("check_in", from)
    .order("check_in", { ascending: true });
  const futureByProperty = new Map<
    string,
    { check_in: string; guest_name: string | null }[]
  >();
  for (const row of (futureRows ?? []) as {
    property_id: string;
    guest_name: string | null;
    check_in: string;
  }[]) {
    const arr = futureByProperty.get(row.property_id) ?? [];
    arr.push({ check_in: row.check_in, guest_name: row.guest_name });
    futureByProperty.set(row.property_id, arr);
  }
  function nextCheckIn(propertyId: string, afterCheckOut: string) {
    const arr = futureByProperty.get(propertyId) ?? [];
    return arr.find((x) => x.check_in >= afterCheckOut) ?? null;
  }

  const today = isoDaysFromNow(0);
  const result: TurnoverWithContext[] = [];
  for (const r of reservations) {
    const t = byReservation.get(r.id);
    if (!t) continue; // insert/refetch raced away — picked up on next read
    const settled = t.status === "done" || t.status === "skipped";
    if (settled && daysBetween(r.check_out, today) > DECAY_DAYS) continue;
    const next = nextCheckIn(r.property_id, r.check_out);
    result.push({
      ...t,
      property_name: r.properties?.name ?? "Untitled property",
      property_address: r.properties?.address ?? null,
      guest_name: r.guest_name,
      check_out: r.check_out,
      gap_nights: next ? daysBetween(r.check_out, next.check_in) : null,
      next_guest_name: next?.guest_name ?? null,
    });
  }
  return result;
}

// Read-only lookup for a single reservation (e.g. the reservation detail
// page). Unlike listTurnovers(), this never creates a row — a reservation
// outside the working window simply has no turnover yet.
export async function getTurnoverForReservation(
  reservationId: string,
): Promise<Turnover | null> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("turnovers")
    .select("*")
    .eq("owner_id", owner)
    .eq("reservation_id", reservationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Turnover) ?? null;
}

export async function updateTurnover(
  id: string,
  patch: Partial<
    Pick<Turnover, "status" | "scheduled_at" | "cleaner_name" | "cleaner_phone" | "notes">
  >,
): Promise<Turnover> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("turnovers")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  const row = data as Turnover;
  if (patch.status) {
    await logEvent({
      recordType: "reservation",
      recordId: row.reservation_id,
      verb: "updated",
      detail: `Turnover marked ${patch.status}`,
    });
  }
  revalidatePath("/turnovers");
  revalidatePath(`/reservations/${row.reservation_id}`);
  revalidatePath("/");
  return row;
}

// Sidebar nav badge — reuses listTurnovers() so the count can never disagree
// with what the /turnovers page itself shows.
export async function pendingTurnoverCount(): Promise<number> {
  try {
    const items = await listTurnovers();
    return items.filter((t) => t.status === "needed").length;
  } catch {
    return 0;
  }
}
