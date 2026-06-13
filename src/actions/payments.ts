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
    .neq("status", "Cancelled")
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
