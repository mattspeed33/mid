// What "paid" means for a monthly rental.
//
// Comparing money-received against the stay's whole total answers the wrong
// question: a three-month stay is not "unpaid" in month one. What the operator
// actually needs to know is whether the guest is current — paid everything the
// schedule says was due *by today*. Anything else is noise until checkout.
//
// Pure, so the reservation view, the payments view and the reconcile path all
// agree without a round trip.

import { buildPaymentSchedule, RENT_DAYS_BASIS, type PaymentCharge } from "@/lib/pricing";

export type PayState =
  | "unknown" // no monthly rent set — nothing to schedule against
  | "not_due" // stay hasn't started billing yet, nothing paid, nothing owed
  | "up_to_date" // paid everything due so far
  | "behind" // a charge is past due and unpaid
  | "paid_in_full"; // the whole stay is covered

export interface PaidToDate {
  state: PayState;
  label: string;
  /** Everything the schedule says should have been billed by `today`. */
  dueToDate: number;
  /** Money actually received and linked to this reservation. */
  paid: number;
  /** The stay's full scheduled value. */
  scheduleTotal: number;
  /** How far short of `dueToDate` the payments are (0 when current). */
  shortfall: number;
  /** The next charge that hasn't come due yet, if any. */
  nextDue: PaymentCharge | null;
}

// Cent-level tolerance: schedules are computed by proration and payments come
// back from Stripe as integers, so an exact >= comparison flags false shortfalls.
const EPSILON = 0.01;

export function paidToDate(
  reservation: {
    monthly_rent: number | null;
    check_in: string;
    check_out: string;
    cleaning_fee: number | null;
    pet_fee: number | null;
  },
  paidAmount: number,
  basis: number = RENT_DAYS_BASIS,
  today: string = new Date().toISOString().slice(0, 10),
): PaidToDate {
  const schedule = buildPaymentSchedule(reservation, basis);
  const round = (n: number) => Math.round(n * 100) / 100;

  if (schedule.length === 0) {
    return {
      state: "unknown",
      label: paidAmount > 0 ? "Linked" : "No rent set",
      dueToDate: 0,
      paid: round(paidAmount),
      scheduleTotal: 0,
      shortfall: 0,
      nextDue: null,
    };
  }

  const dueToDate = round(
    schedule.filter((c) => c.dueDate <= today).reduce((s, c) => s + c.amount, 0),
  );
  const scheduleTotal = round(schedule.reduce((s, c) => s + c.amount, 0));
  const paid = round(paidAmount);
  const nextDue = schedule.find((c) => c.dueDate > today) ?? null;

  if (paid + EPSILON >= scheduleTotal) {
    return {
      state: "paid_in_full",
      label: "Paid in full",
      dueToDate,
      paid,
      scheduleTotal,
      shortfall: 0,
      nextDue: null,
    };
  }

  if (dueToDate <= 0) {
    return {
      state: paid > 0 ? "up_to_date" : "not_due",
      label: paid > 0 ? "Paid ahead" : "Not due yet",
      dueToDate,
      paid,
      scheduleTotal,
      shortfall: 0,
      nextDue,
    };
  }

  if (paid + EPSILON >= dueToDate) {
    return {
      state: "up_to_date",
      label: "Up to date",
      dueToDate,
      paid,
      scheduleTotal,
      shortfall: 0,
      nextDue,
    };
  }

  return {
    state: "behind",
    label: paid > 0 ? "Behind" : "Payment due",
    dueToDate,
    paid,
    scheduleTotal,
    shortfall: round(dueToDate - paid),
    nextDue,
  };
}

export function payTone(state: PayState): "income" | "expense" | undefined {
  if (state === "paid_in_full" || state === "up_to_date") return "income";
  if (state === "behind") return "expense";
  return undefined;
}
