import type { Category, Entity, Transaction } from "./types";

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
