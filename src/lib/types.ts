// Shared domain types, mirroring the Postgres enums in
// supabase/migrations/0001_init.sql. Keep these in sync with the DB.

export const ENTITIES = ["Auto Nova", "Novus Holdings"] as const;
export type Entity = (typeof ENTITIES)[number];

export const STRATEGIES = ["STR", "MTR", "LTR"] as const;
export type Strategy = (typeof STRATEGIES)[number];

export const PROPERTY_STATUSES = ["Active", "Inactive", "Renovation"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const TXN_TYPES = ["Spend", "Receive"] as const;
export type TxnType = (typeof TXN_TYPES)[number];

// Schedule E expense categories, plus the two non-deductible movements
// (Income, Transfer) and a catch-all. Order is the display order.
export const CATEGORIES = [
  "Advertising",
  "Auto & Travel",
  "Cleaning & Maintenance",
  "Commissions",
  "Insurance",
  "Legal & Professional",
  "Management Fees",
  "Mortgage Interest",
  "Repairs",
  "Supplies",
  "Taxes",
  "Utilities",
  "Software & Subscriptions",
  "Income",
  "Transfer",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Property {
  id: string;
  name: string;
  address: string | null;
  entity: Entity;
  strategy: Strategy;
  status: PropertyStatus;
  wifi_network: string | null;
  wifi_password: string | null;
  lockbox_code: string | null;
  air_filter_size: string | null;
  monthly_rent: number | null;
  mortgage_payment: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// Fields the user can edit; id/timestamps are managed by the DB.
export type PropertyInput = Omit<
  Property,
  "id" | "created_at" | "updated_at"
>;

export interface Transaction {
  id: string;
  date: string; // ISO date (YYYY-MM-DD)
  payee: string;
  amount: number; // negative = expense, positive = income
  transaction_type: TxnType;
  reference: string | null;
  category: Category;
  property_id: string | null;
  entity: Entity | null;
  balance: number | null;
  source: string | null;
  notes: string | null;
  reservation_id: string | null; // V2: linked payout reconciliation
  created_at: string;
  updated_at: string;
}

// A row as parsed from a Relay CSV, before categorization.
export interface ParsedTxn {
  date: string; // ISO date (YYYY-MM-DD)
  payee: string;
  transaction_type: TxnType;
  reference: string | null;
  amount: number;
  balance: number | null;
}

// A parsed row enriched with Claude's suggestion and user overrides,
// held in the review table before save.
export interface ReviewRow extends ParsedTxn {
  category: Category;
  property_id: string | null;
}

// ---------- V2: reservations & iCal feeds ----------
// Mirrors supabase/migrations/20260611000000_reservations.sql.

export const PLATFORMS = [
  "Airbnb",
  "Furnished Finder",
  "VRBO",
  "Direct",
  "Other",
] as const;
export type Platform = (typeof PLATFORMS)[number];

export const RESERVATION_STATUSES = [
  "Inquiry",
  "Confirmed",
  "Active",
  "Completed",
  "Cancelled",
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export interface Reservation {
  id: string;
  property_id: string;
  platform: Platform;
  guest_name: string | null;
  check_in: string; // ISO date
  check_out: string; // ISO date (exclusive — nights = check_out - check_in)
  status: ReservationStatus;
  total_rent: number | null;
  notes: string | null;
  external_uid: string | null; // iCal UID; null for manual rows
  feed_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface IcalFeed {
  id: string;
  property_id: string;
  platform: Platform;
  url: string;
  last_synced_at: string | null;
  created_at: string;
}
