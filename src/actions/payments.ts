"use server";

import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { buildPaymentSchedule, type PaymentCharge } from "@/lib/pricing";
import { getSettings } from "@/actions/settings";
import type { Reservation, Transaction } from "@/lib/types";

export interface UpcomingPayment {
  reservation_id: string;
  guest_name: string | null;
  property_id: string;
  dueDate: string;
  amount: number;
  kind: PaymentCharge["kind"];
}

export interface FailedPayment {
  id: string;
  guest_name: string | null;
  property_id: string;
  check_in: string;
}

export interface PaymentsData {
  upcoming: UpcomingPayment[];
  paid: Transaction[];
  failed: FailedPayment[];
  totals: { upcoming: number };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// Aggregate payments for the owner across all billing reservations:
//  - upcoming: projected future charges (from buildPaymentSchedule), skipping
//    the charges already collected (one per linked Stripe payment).
//  - paid: the actual Stripe income transactions (real money in).
//  - failed: reservations whose last payment attempt failed.
export async function listPayments(): Promise<PaymentsData> {
  const owner = await currentOwner();
  const today = todayIso();
  const basis = (await getSettings()).rent_days_basis;

  const { data: resRows } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .not("monthly_rent", "is", null);
  const reservations = (resRows ?? []) as Reservation[];

  // Actual collected payments (Stripe income linked to a reservation).
  const { data: txRows } = await supabase
    .from("transactions")
    .select("*")
    .eq("owner_id", owner)
    .not("reservation_id", "is", null)
    .gt("amount", 0)
    .order("date", { ascending: false });
  const paid = (txRows ?? []) as Transaction[];

  const paidCount = new Map<string, number>();
  for (const t of paid) {
    if (t.reservation_id)
      paidCount.set(t.reservation_id, (paidCount.get(t.reservation_id) ?? 0) + 1);
  }

  const upcoming: UpcomingPayment[] = [];
  for (const r of reservations) {
    const schedule = buildPaymentSchedule(r, basis);
    const skip = paidCount.get(r.id) ?? 0;
    schedule.forEach((c, i) => {
      if (i < skip) return; // already collected
      if (c.dueDate < today) return; // only future charges are "upcoming"
      upcoming.push({
        reservation_id: r.id,
        guest_name: r.guest_name,
        property_id: r.property_id,
        dueDate: c.dueDate,
        amount: c.amount,
        kind: c.kind,
      });
    });
  }
  upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const failed: FailedPayment[] = reservations
    .filter((r) => r.payment_status === "failed")
    .map((r) => ({
      id: r.id,
      guest_name: r.guest_name,
      property_id: r.property_id,
      check_in: r.check_in,
    }));

  const upcomingTotal =
    Math.round(upcoming.reduce((s, c) => s + c.amount, 0) * 100) / 100;

  return { upcoming, paid, failed, totals: { upcoming: upcomingTotal } };
}

/* ---------- what Stripe has done lately (dashboard + sidebar badge) ---------- */

// The webhook already records every event it handles as a record_event on the
// reservation with actor "Stripe". Those rows were only ever visible inside one
// reservation's Activity tab, so money arriving — or failing to — was invisible
// unless you happened to open that booking. This reads them back owner-wide.
//
// Nothing new is stored: the events already exist, and a notifications table
// would be a second copy of the same truth to keep in sync.

export type PaymentActivityTone = "received" | "failed" | "started";

export interface PaymentActivityItem {
  id: string;
  reservationId: string;
  guestName: string | null;
  propertyName: string | null;
  detail: string;
  tone: PaymentActivityTone;
  createdAt: string;
}

// The webhook logs verb "paid" for both checkout.session.completed and
// invoice.paid, so the detail text is what separates them. Mirrors the strings
// in src/app/api/webhooks/stripe/route.ts — keep the two in step.
function activityTone(verb: string, detail: string): PaymentActivityTone {
  const d = detail.toLowerCase();
  if (d.includes("failed")) return "failed";
  if (verb === "paid" && d.includes("received")) return "received";
  return "started";
}

export async function listPaymentActivity(
  limit = 8,
): Promise<PaymentActivityItem[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("record_events")
      .select("id, record_id, verb, detail, created_at")
      .eq("owner_id", owner)
      .eq("record_type", "reservation")
      .eq("actor", "Stripe")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data?.length) return [];

    // Resolve guest + property names in two batched queries, not one per row.
    const ids = [...new Set(data.map((e) => e.record_id as string))];
    const { data: resRows } = await supabase
      .from("reservations")
      .select("id, guest_name, property_id")
      .eq("owner_id", owner)
      .in("id", ids);

    const propIds = [
      ...new Set(
        (resRows ?? [])
          .map((r) => r.property_id as string | null)
          .filter((x): x is string => !!x),
      ),
    ];
    const propNames = new Map<string, string>();
    if (propIds.length) {
      const { data: props } = await supabase
        .from("properties")
        .select("id, name")
        .eq("owner_id", owner)
        .in("id", propIds);
      for (const p of props ?? []) propNames.set(p.id as string, p.name as string);
    }

    const byId = new Map(
      (resRows ?? []).map((r) => [
        r.id as string,
        {
          guestName: (r.guest_name as string) ?? null,
          propertyName: r.property_id
            ? propNames.get(r.property_id as string) ?? null
            : null,
        },
      ]),
    );

    return data
      // A deleted reservation leaves its events behind; a row we can't name
      // isn't worth showing.
      .filter((e) => byId.has(e.record_id as string))
      .map((e) => {
        const meta = byId.get(e.record_id as string)!;
        return {
          id: e.id as string,
          reservationId: e.record_id as string,
          guestName: meta.guestName,
          propertyName: meta.propertyName,
          detail: (e.detail as string) ?? "Payment update",
          tone: activityTone(e.verb as string, (e.detail as string) ?? ""),
          createdAt: e.created_at as string,
        };
      });
  } catch (err) {
    console.warn("listPaymentActivity failed:", err);
    return [];
  }
}

// Sidebar badge. Head-only count rather than reusing listPayments(), which
// loads every billing reservation and rebuilds their schedules — far too much
// work for a number rendered on every page load. Fail-soft to 0, mirroring
// pendingRequestCount.
export async function failedPaymentCount(): Promise<number> {
  try {
    const owner = await currentOwner();
    const { count, error } = await supabase
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", owner)
      .eq("payment_status", "failed");
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}
