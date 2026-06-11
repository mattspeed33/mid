// Email template variables. Pure functions shared by the editor (sample
// preview) and the send path (real render). Tokens are single-brace, e.g.
// {guest_name}, {property_wifi} — unknown tokens are left untouched so typos
// stay visible.

import { formatDate, formatMoney } from "@/lib/format";
import { nightsBetween } from "@/lib/pricing";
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
  { token: "total", label: "Total rent" },
  { token: "cleaning_fee", label: "Cleaning fee" },
  { token: "parking", label: "Parking" },
  { token: "trash_day", label: "Trash day" },
  { token: "house_rules", label: "House rules" },
  { token: "company_name", label: "Company name" },
  { token: "lease_link", label: "Lease link" },
  { token: "stripe_checkout_link", label: "Stripe checkout link" },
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
}: {
  reservation: Reservation | null;
  property: Property | null;
  settings: Settings;
}): Record<string, string> {
  const cleaning = reservation?.cleaning_fee ?? property?.cleaning_fee ?? null;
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
    nights: reservation
      ? String(nightsBetween(reservation.check_in, reservation.check_out))
      : "",
    total: reservation?.total_rent != null ? formatMoney(reservation.total_rent) : "",
    cleaning_fee: cleaning != null ? formatMoney(cleaning) : "",
    parking: property?.parking_notes ?? "",
    trash_day: property?.trash_day ?? "",
    house_rules: property?.house_rules ?? "",
    company_name: settings.company_name,
    lease_link: reservation?.lease_url ?? "",
    stripe_checkout_link: reservation?.checkout_url ?? "",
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
  check_in: "Jun 14, 2026",
  check_out: "Jul 29, 2026",
  check_in_time: "3:00 PM",
  check_out_time: "11:00 AM",
  nights: "45",
  total: "$2,879.51",
  cleaning_fee: "$150.00",
  parking: "Driveway, 1 car",
  trash_day: "Tuesday",
  house_rules: "No smoking · Quiet hours 10pm–8am",
  company_name: "Modernova",
  lease_link: "https://modernovahomes.com/lease/abc123",
  stripe_checkout_link: "https://checkout.stripe.com/c/pay/abc123",
};

export function renderTemplate(
  text: string,
  ctx: Record<string, string>,
): string {
  return text.replace(/\{([a-z_]+)\}/g, (m, t) => (t in ctx ? ctx[t] : m));
}
