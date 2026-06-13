// Reservation pricing. Everything derives from the property's monthly rent,
// prorated on a 30.5-day month: a stay's rent = nights × (monthly_rent / 30.5),
// then cleaning fee + pet fee are added. Pure functions shared by the server
// actions (authoritative) and the reservation UI (instant feedback) so both
// agree to the cent.

export const RENT_DAYS_BASIS = 30.5;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Nights between two ISO dates (check_out is exclusive — the morning they leave).
export function nightsBetween(checkIn: string, checkOut: string): number {
  const ms = Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`);
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.round(ms / 86_400_000));
}

// Nightly rate from a monthly amount on the day basis (default 30.5, overridable
// from settings).
export function nightlyRate(
  monthly: number | null | undefined,
  basis: number = RENT_DAYS_BASIS,
): number {
  return monthly != null ? monthly / (basis || RENT_DAYS_BASIS) : 0;
}

// Prorated rent for the stay (before fees), rounded to cents.
export function rentSubtotal(
  monthly: number | null | undefined,
  checkIn: string,
  checkOut: string,
  basis: number = RENT_DAYS_BASIS,
): number {
  return round2(nightlyRate(monthly, basis) * nightsBetween(checkIn, checkOut));
}

// Add whole calendar months to an ISO date (YYYY-MM-DD), clamping the day when
// the target month is shorter (Jan 31 + 1mo → Feb 28). UTC throughout.
export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const idx = m - 1 + months;
  const ty = y + Math.floor(idx / 12);
  const tm = ((idx % 12) + 12) % 12;
  const daysInTarget = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const td = Math.min(d, daysInTarget);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${ty}-${pad(tm + 1)}-${pad(td)}`;
}

export interface MonthlyPlan {
  fullMonths: number; // whole-month charges at the full monthly rent
  remainderDays: number; // leftover days after the last full month (0 if none)
  finalProrated: number; // prorated charge for the remainder (0 if none)
  rentTotal: number; // fullMonths × monthly + finalProrated
}

// How the rent is actually billed: the guest pays the full monthly rent for each
// whole calendar month of the stay (counted from check-in), then a single
// prorated charge for any leftover days. So 45 days = one full month + ~half a
// month, not two full months. This is the source of truth for both the Stripe
// subscription schedule and the lease email's total, so they always agree.
// A stay shorter than one calendar month is billed as one full month (the
// booking minimum) — proration only ever applies to a trailing partial month.
export function buildMonthlyPlan(
  monthly: number | null | undefined,
  checkIn: string,
  checkOut: string,
  basis: number = RENT_DAYS_BASIS,
): MonthlyPlan {
  if (monthly == null || monthly <= 0) {
    return { fullMonths: 0, remainderDays: 0, finalProrated: 0, rentTotal: 0 };
  }
  let fullMonths = 0;
  // ISO dates compare correctly as strings (zero-padded YYYY-MM-DD).
  while (addMonthsISO(checkIn, fullMonths + 1) <= checkOut) fullMonths++;
  const lastFullDate = addMonthsISO(checkIn, fullMonths);
  let remainderDays = nightsBetween(lastFullDate, checkOut);
  let finalProrated = 0;
  if (fullMonths === 0) {
    // Whole stay is under one calendar month → bill one full month.
    fullMonths = 1;
    remainderDays = 0;
  } else if (remainderDays > 0) {
    finalProrated = Math.min(
      monthly,
      round2((monthly / (basis || RENT_DAYS_BASIS)) * remainderDays),
    );
  }
  return {
    fullMonths,
    remainderDays,
    finalProrated,
    rentTotal: round2(fullMonths * monthly + finalProrated),
  };
}

export interface PaymentCharge {
  dueDate: string; // ISO date the charge is billed
  amount: number;
  kind: "first" | "month" | "final";
}

// Projected per-charge schedule for a stay, mirroring how the Stripe
// subscription bills (so the forecast matches reality): the first charge
// (month + one-time fees) on check-in, a full month on each month-anniversary,
// then a single prorated charge for the leftover days. Empty when no monthly rent.
export function buildPaymentSchedule(
  r: {
    monthly_rent: number | null;
    check_in: string;
    check_out: string;
    cleaning_fee: number | null;
    pet_fee: number | null;
  },
  basis: number = RENT_DAYS_BASIS,
): PaymentCharge[] {
  const monthly = r.monthly_rent;
  if (monthly == null || monthly <= 0) return [];
  const plan = buildMonthlyPlan(monthly, r.check_in, r.check_out, basis);
  const fees = (r.cleaning_fee ?? 0) + (r.pet_fee ?? 0);
  const charges: PaymentCharge[] = [];
  for (let k = 0; k < plan.fullMonths; k++) {
    charges.push({
      dueDate: addMonthsISO(r.check_in, k),
      amount: round2(k === 0 ? monthly + fees : monthly),
      kind: k === 0 ? "first" : "month",
    });
  }
  if (plan.finalProrated > 0) {
    charges.push({
      dueDate: addMonthsISO(r.check_in, plan.fullMonths),
      amount: plan.finalProrated,
      kind: "final",
    });
  }
  return charges;
}

// Full reservation total: billed rent (full months + prorated final) + cleaning
// + pet, rounded to cents.
export function computeReservationTotal(
  r: {
    monthly_rent: number | null;
    check_in: string;
    check_out: string;
    cleaning_fee: number | null;
    pet_fee: number | null;
  },
  basis: number = RENT_DAYS_BASIS,
): number {
  const plan = buildMonthlyPlan(r.monthly_rent, r.check_in, r.check_out, basis);
  return round2(plan.rentTotal + (r.cleaning_fee ?? 0) + (r.pet_fee ?? 0));
}
