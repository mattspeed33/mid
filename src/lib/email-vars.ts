// Email template variables. Pure functions shared by the editor (sample
// preview) and the send path (real render). Tokens are single-brace, e.g.
// {guest_name}, {property_wifi} — unknown tokens are left untouched so typos
// stay visible.

import { formatDate, formatMoney } from "@/lib/format";
import { buildMonthlyPlan, nightsBetween } from "@/lib/pricing";
import type { Property, Reservation, Settings } from "@/lib/types";

export const EMAIL_VARIABLES: { token: string; label: string }[] = [
  { token: "guest_name", label: "Guest name" },
  { token: "property_name", label: "Property name" },
  { token: "property_address", label: "Address" },
  { token: "property_wifi", label: "WiFi (network + password)" },
  { token: "wifi_network", label: "WiFi network" },
  { token: "wifi_password", label: "WiFi password" },
  { token: "lockbox_code", label: "Lockbox code" },
  { token: "check_in", label: "Check-in date" },
  { token: "check_out", label: "Check-out date" },
  { token: "check_in_time", label: "Check-in time" },
  { token: "check_out_time", label: "Check-out time" },
  { token: "nights", label: "Nights" },
  { token: "months", label: "Length in months" },
  { token: "stay_length", label: "Stay length (friendly)" },
  { token: "monthly_rent", label: "Monthly rent" },
  { token: "cleaning_fee", label: "Cleaning fee" },
  { token: "pet_fee", label: "Pet fee" },
  { token: "fees_total", label: "One-time fees (cleaning + pet)" },
  { token: "total", label: "Total for the stay" },
  { token: "due_today", label: "Due today (first month + fees)" },
  { token: "full_months", label: "Full months billed" },
  { token: "final_prorated", label: "Prorated final charge" },
  { token: "parking", label: "Parking" },
  { token: "trash_day", label: "Trash day" },
  { token: "house_rules", label: "House rules" },
  { token: "company_name", label: "Company name" },
  { token: "lease_link", label: "Lease link" },
  { token: "stripe_checkout_link", label: "Stripe checkout link" },
  { token: "intake_link", label: "Guest-details form link" },
];

function wifi(network: string | null, password: string | null): string {
  if (network && password) return `${network} — password: ${password}`;
  return network || password || "";
}

// Resolve real values from a reservation + property + settings. Any may be null
// (e.g. a thread with no linked reservation) — those tokens resolve to "".
export function buildContext({
  reservation,
  property,
  settings,
  intakeUrl,
}: {
  reservation: Reservation | null;
  property: Property | null;
  settings: Settings;
  // The intake link isn't a reservation column — it's derived from the
  // guest_intakes row — so callers that have one pass it in. Optional, so every
  // existing caller keeps working and {intake_link} resolves to "".
  intakeUrl?: string | null;
}): Record<string, string> {
  const cleaning = reservation?.cleaning_fee ?? property?.cleaning_fee ?? null;
  const pet = reservation?.pet_fee ?? property?.pet_fee ?? null;
  const monthly = reservation?.monthly_rent ?? property?.monthly_rent ?? null;
  const feesTotal = (cleaning ?? 0) + (pet ?? 0);
  const dueToday = (monthly ?? 0) + feesTotal;
  const nights = reservation
    ? nightsBetween(reservation.check_in, reservation.check_out)
    : 0;

  // How the rent is actually billed (full months + a prorated final), so the
  // email's total matches the Stripe subscription schedule to the cent. Respect
  // a manually-set custom total; otherwise derive it from the plan.
  const plan = reservation
    ? buildMonthlyPlan(monthly, reservation.check_in, reservation.check_out)
    : null;
  const planTotal = plan ? Math.round((plan.rentTotal + feesTotal) * 100) / 100 : null;
  const totalValue =
    reservation?.rent_is_custom && reservation.total_rent != null
      ? reservation.total_rent
      : planTotal;
  // Calendar-month length (~30.44 days/mo), rounded to one decimal.
  const monthsNum = nights > 0 ? Math.round((nights / 30.4375) * 10) / 10 : 0;
  const monthsLabel = Number.isInteger(monthsNum)
    ? String(monthsNum)
    : monthsNum.toFixed(1);
  const stayLength = !reservation
    ? ""
    : monthsNum >= 1
      ? `${monthsLabel} months (${nights} nights)`
      : `${nights} nights`;

  return {
    guest_name: reservation?.guest_name ?? "",
    property_name: property?.name ?? "",
    property_address: property?.address ?? "",
    property_wifi: wifi(
      property?.wifi_network ?? null,
      property?.wifi_password ?? null,
    ),
    wifi_network: property?.wifi_network ?? "",
    wifi_password: property?.wifi_password ?? "",
    lockbox_code: property?.lockbox_code ?? "",
    check_in: reservation ? formatDate(reservation.check_in) : "",
    check_out: reservation ? formatDate(reservation.check_out) : "",
    check_in_time: property?.check_in_time ?? "",
    check_out_time: property?.check_out_time ?? "",
    nights: reservation ? String(nights) : "",
    months: reservation ? monthsLabel : "",
    stay_length: stayLength,
    monthly_rent: monthly != null ? formatMoney(monthly) : "",
    total: totalValue != null ? formatMoney(totalValue) : "",
    cleaning_fee: cleaning != null ? formatMoney(cleaning) : "",
    pet_fee: pet != null && pet > 0 ? formatMoney(pet) : "",
    fees_total: formatMoney(feesTotal),
    due_today: formatMoney(dueToday),
    full_months: plan ? String(plan.fullMonths) : "",
    final_prorated: plan && plan.finalProrated > 0 ? formatMoney(plan.finalProrated) : "",
    parking: property?.parking_notes ?? "",
    trash_day: property?.trash_day ?? "",
    house_rules: property?.house_rules ?? "",
    company_name: settings.company_name,
    lease_link: reservation?.lease_url ?? "",
    stripe_checkout_link: reservation?.checkout_url ?? "",
    intake_link: intakeUrl ?? "",
  };
}

// Realistic values for the template editor's live preview.
export const SAMPLE_CONTEXT: Record<string, string> = {
  guest_name: "Jordan",
  property_name: "Hilltop Hideaway",
  property_address: "5 Bristol Dr, Greenville",
  property_wifi: "Hilltop-5G — password: sunsets123",
  wifi_network: "Hilltop-5G",
  wifi_password: "sunsets123",
  lockbox_code: "4827",
  check_in: "Jun 1, 2026",
  check_out: "Sep 1, 2026",
  check_in_time: "3:00 PM",
  check_out_time: "11:00 AM",
  nights: "92",
  months: "3",
  stay_length: "3 months (92 nights)",
  monthly_rent: "$2,000.00",
  total: "$6,400.00",
  cleaning_fee: "$150.00",
  pet_fee: "$250.00",
  fees_total: "$400.00",
  due_today: "$2,400.00",
  full_months: "3",
  final_prorated: "",
  parking: "Driveway, 1 car",
  trash_day: "Tuesday",
  house_rules: "No smoking · Quiet hours 10pm–8am",
  company_name: "Modernova",
  lease_link: "https://modernovahomes.com/lease/abc123",
  stripe_checkout_link: "https://checkout.stripe.com/c/pay/abc123",
  intake_link: "https://modernovahomes.com/intake/abc123",
};

export function renderTemplate(
  text: string,
  ctx: Record<string, string>,
): string {
  return text.replace(/\{([a-z_]+)\}/g, (m, t) => (t in ctx ? ctx[t] : m));
}
