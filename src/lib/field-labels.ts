// Human labels for record fields, shared by the activity log (events.ts) and
// the record UI (save-failure toasts) so messages read identically in both.
// Plain module — safe to import from client components, unlike a "use server"
// file whose exports must all be async.

export const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  address: "Address",
  entity: "Entity",
  strategy: "Strategy",
  status: "Status",
  wifi_network: "WiFi network",
  wifi_password: "WiFi password",
  lockbox_code: "Lockbox code",
  air_filter_size: "Air filter size",
  monthly_rent: "Monthly rent",
  mortgage_payment: "Mortgage payment",
  notes: "Notes",
  check_in_time: "Check-in time",
  check_out_time: "Check-out time",
  max_guests: "Max guests",
  bedrooms: "Bedrooms",
  bathrooms: "Bathrooms",
  cleaning_fee: "Cleaning fee",
  cleaner_name: "Cleaner",
  cleaner_phone: "Cleaner phone",
  parking_notes: "Parking",
  trash_day: "Trash day",
  house_rules: "House rules",
  pet_fee: "Pet fee",
  guest_name: "Guest",
  platform: "Platform",
  check_in: "Check-in",
  check_out: "Check-out",
  total_rent: "Total rent",
  // Guest intake (guest_intakes) — same labels the intake form asks with.
  date_of_birth: "Date of birth",
  phone: "Phone",
  employer: "Employer",
  employer_phone: "Employer phone",
};

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key;
}
