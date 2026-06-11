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

// Full reservation total: prorated rent + cleaning + pet, rounded to cents.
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
  const rent = rentSubtotal(r.monthly_rent, r.check_in, r.check_out, basis);
  return round2(rent + (r.cleaning_fee ?? 0) + (r.pet_fee ?? 0));
}
