import type {
  Category,
  Entity,
  Property,
  Reservation,
  Transaction,
} from "./types";

// Income/expense/net, with expense stored as a positive magnitude.
// Transfers are excluded everywhere (non-deductible account movements that
// would otherwise distort totals).
export interface Rollup {
  income: number;
  expense: number;
  net: number;
}

const EMPTY: Rollup = { income: 0, expense: 0, net: 0 };

function add(r: Rollup, amount: number): Rollup {
  if (amount >= 0) return { ...r, income: r.income + amount };
  return { ...r, expense: r.expense + -amount };
}

function finalize(r: Rollup): Rollup {
  return { ...r, net: r.income - r.expense };
}

function bucket(
  txns: Transaction[],
  keyOf: (t: Transaction) => string,
): Map<string, Rollup> {
  const m = new Map<string, Rollup>();
  for (const t of txns) {
    if (t.category === "Transfer") continue;
    const k = keyOf(t);
    m.set(k, add(m.get(k) ?? EMPTY, t.amount));
  }
  for (const [k, v] of m) m.set(k, finalize(v));
  return m;
}

export function totals(txns: Transaction[]): Rollup {
  let r = EMPTY;
  for (const t of txns) {
    if (t.category === "Transfer") continue;
    r = add(r, t.amount);
  }
  return finalize(r);
}

export interface MonthRow extends Rollup {
  month: string; // YYYY-MM
}
export function byMonth(txns: Transaction[]): MonthRow[] {
  const m = bucket(txns, (t) => t.date.slice(0, 7));
  return [...m.entries()]
    .map(([month, r]) => ({ month, ...r }))
    .sort((a, b) => b.month.localeCompare(a.month));
}

export interface PropertyRow extends Rollup {
  propertyId: string | null;
}
export function byProperty(txns: Transaction[]): PropertyRow[] {
  const m = bucket(txns, (t) => t.property_id ?? "__none__");
  return [...m.entries()]
    .map(([k, r]) => ({ propertyId: k === "__none__" ? null : k, ...r }))
    .sort((a, b) => b.net - a.net);
}

export interface EntityRow extends Rollup {
  entity: Entity | null;
}
export function byEntity(txns: Transaction[]): EntityRow[] {
  const m = bucket(txns, (t) => t.entity ?? "__none__");
  return [...m.entries()]
    .map(([k, r]) => ({
      entity: k === "__none__" ? null : (k as Entity),
      ...r,
    }))
    .sort((a, b) => b.net - a.net);
}

export interface CategoryRow {
  category: Category;
  total: number; // signed: spending is negative
}
export function byCategory(txns: Transaction[]): CategoryRow[] {
  const m = new Map<Category, number>();
  for (const t of txns) {
    m.set(t.category, (m.get(t.category) ?? 0) + t.amount);
  }
  return [...m.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => a.total - b.total); // largest expense first
}

// ---------- V2: reservation / occupancy metrics ----------
// Reservations counted toward occupancy & revenue (exclude Inquiry/Cancelled).
const COUNTED = new Set(["Confirmed", "Active", "Completed"]);

// Whole days since the Unix epoch for a YYYY-MM-DD string (UTC, drift-free).
function dayNum(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

// Nights a reservation occupies that fall within [from, to] (inclusive days).
// A reservation occupies nights [check_in .. check_out-1]; the checkout day is
// not a night stayed.
function overlapNights(r: Reservation, from: string, to: string): number {
  const winStart = dayNum(from);
  const winEnd = dayNum(to); // inclusive
  const resStart = dayNum(r.check_in);
  const resEnd = dayNum(r.check_out) - 1; // last night
  const lo = Math.max(winStart, resStart);
  const hi = Math.min(winEnd, resEnd);
  return Math.max(0, hi - lo + 1);
}

function reservationNights(r: Reservation): number {
  return Math.max(0, dayNum(r.check_out) - dayNum(r.check_in));
}

export interface OccupancyStats {
  bookedNights: number;
  availableNights: number;
  occupancy: number; // 0..1
  revenue: number; // booking revenue prorated into the window
  adr: number; // revenue / bookedNights
  revpar: number; // revenue / availableNights
}

// Portfolio occupancy over [from, to]. Available nights = (# Active properties,
// or just `propertyId` if given and Active) × nights in the window.
export function occupancyStats(
  reservations: Reservation[],
  properties: Property[],
  from: string,
  to: string,
  propertyId?: string,
): OccupancyStats {
  const windowNights = Math.max(0, dayNum(to) - dayNum(from) + 1);
  const activeUnits = propertyId
    ? properties.filter((p) => p.id === propertyId && p.status === "Active")
        .length
    : properties.filter((p) => p.status === "Active").length;
  const availableNights = activeUnits * windowNights;

  let bookedNights = 0;
  let revenue = 0;
  for (const r of reservations) {
    if (!COUNTED.has(r.status)) continue;
    if (propertyId && r.property_id !== propertyId) continue;
    const ov = overlapNights(r, from, to);
    if (ov === 0) continue;
    bookedNights += ov;
    const total = r.total_rent ?? 0;
    const resNights = reservationNights(r);
    revenue += resNights > 0 ? total * (ov / resNights) : total;
  }

  return {
    bookedNights,
    availableNights,
    occupancy: availableNights > 0 ? bookedNights / availableNights : 0,
    revenue,
    adr: bookedNights > 0 ? revenue / bookedNights : 0,
    revpar: availableNights > 0 ? revenue / availableNights : 0,
  };
}

// Reservations active on `today` (today in [check_in, check_out)).
export function currentGuests(
  reservations: Reservation[],
  today: string,
): Reservation[] {
  return reservations
    .filter(
      (r) =>
        COUNTED.has(r.status) &&
        r.check_in <= today &&
        today < r.check_out,
    )
    .sort((a, b) => a.check_out.localeCompare(b.check_out));
}

export interface UpcomingItem {
  reservation: Reservation;
  kind: "check-in" | "checkout";
  date: string;
}

// Check-ins and checkouts within the next `days` days (exclusive of today's
// past). Sorted by date.
export function upcoming(
  reservations: Reservation[],
  today: string,
  days: number,
): UpcomingItem[] {
  const horizon = dayNum(today) + days;
  const out: UpcomingItem[] = [];
  for (const r of reservations) {
    if (!COUNTED.has(r.status)) continue;
    const ci = dayNum(r.check_in);
    const co = dayNum(r.check_out);
    const t = dayNum(today);
    if (ci >= t && ci <= horizon)
      out.push({ reservation: r, kind: "check-in", date: r.check_in });
    if (co >= t && co <= horizon)
      out.push({ reservation: r, kind: "checkout", date: r.check_out });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// Active properties with no reservation occupying `today`.
export function vacantUnits(
  properties: Property[],
  reservations: Reservation[],
  today: string,
): Property[] {
  const occupied = new Set(
    currentGuests(reservations, today).map((r) => r.property_id),
  );
  return properties.filter(
    (p) => p.status === "Active" && !occupied.has(p.id),
  );
}
