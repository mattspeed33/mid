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
  guest_name: "Guest",
  platform: "Platform",
  check_in: "Check-in",
  check_out: "Check-out",
  total_rent: "Total rent",
};

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key;
}
