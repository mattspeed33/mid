// The lead-quality fit matrix. A deterministic, transparent score (0–100 + A/B/C)
// built from five weighted factors — how well a lead's *needs* match one of *our
// properties* and, above all, how well their move-in fills that property's *next
// vacancy*. It complements the opaque AI tier (scoreLeadAI) with a breakdown you
// can read and that recomputes live as bookings change.
//
// This module is PURE (no IO, no server-only): the matcher in actions/lead-match.ts
// does the queries and hands plain data in. That keeps the types importable by the
// client components that render the breakdown.

import type { Lead, LeadTier, Property, Settings } from "@/lib/types";

export type MatrixFactorKey =
  | "availability"
  | "stay"
  | "budget"
  | "capacity"
  | "tenant";

export interface MatrixFactor {
  key: MatrixFactorKey;
  label: string;
  weight: number; // 0–1, the factor's share before renormalization
  score: number; // 0–100
  detail: string; // human-readable one-liner for the UI
}

export interface MatrixResult {
  overall: number; // 0–100, renormalized weighted mean of present factors
  tier: LeadTier;
  factors: MatrixFactor[]; // only the factors we could actually score
  propertyId: string | null;
  propertyName: string | null;
  nextFree: string | null; // the matched property's next vacancy date (ISO)
}

// What a lead is asking for, normalized from the row + its enrichment jsonb.
export interface LeadNeeds {
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
  budgetMonthly: number | null;
  occupants: number | null;
  hasPets: boolean | null;
  profession: string | null;
  profileSummary: string | null;
  signalCount: number;
}

const WEIGHTS: Record<MatrixFactorKey, number> = {
  availability: 0.3,
  stay: 0.25,
  budget: 0.2,
  capacity: 0.15,
  tenant: 0.1,
};

const LABELS: Record<MatrixFactorKey, string> = {
  availability: "Fills next vacancy",
  stay: "Stay length",
  budget: "Budget fit",
  capacity: "Capacity fit",
  tenant: "Tenant quality",
};

function clamp(n: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, n));
}

export function daysBetween(aIso: string, bIso: string): number {
  return Math.round((Date.parse(aIso) - Date.parse(bIso)) / 86_400_000);
}

export function tierFromScore(score: number): LeadTier {
  if (score >= 75) return "A";
  if (score >= 50) return "B";
  return "C";
}

// A 4-level quality grade for the pipeline card — letters, not numbers. Used for
// the overall fit and for each factor we surface on the tile.
export type Grade = "A" | "B" | "C" | "D";

export function gradeFromScore(score: number): Grade {
  if (score >= 80) return "A";
  if (score >= 65) return "B";
  if (score >= 50) return "C";
  return "D";
}

// The three factor grades shown on a lead card: vacancy fit, length of stay, and
// tenant quality. null when that factor couldn't be scored (e.g. no dates yet).
export function cardGrades(result: MatrixResult): {
  vacancy: Grade | null;
  stay: Grade | null;
  tenant: Grade | null;
} {
  const grade = (key: MatrixFactorKey): Grade | null => {
    const f = result.factors.find((x) => x.key === key);
    return f ? gradeFromScore(f.score) : null;
  };
  return {
    vacancy: grade("availability"),
    stay: grade("stay"),
    tenant: grade("tenant"),
  };
}

// Pure port of nextFreeFrom (actions/reservations.ts): earliest date on/after
// `fromDate` that this list of stays leaves the property free. Reservations need
// not be pre-sorted. ISO YYYY-MM-DD compares lexicographically = chronologically.
export function nextFreeFromList(
  reservations: { check_in: string; check_out: string }[],
  fromDate: string,
): string {
  const active = reservations
    .filter((r) => r.check_out > fromDate)
    .sort((a, b) => (a.check_in < b.check_in ? -1 : a.check_in > b.check_in ? 1 : 0));
  let cursor = fromDate;
  for (const b of active) {
    if (b.check_in > cursor) break; // gap before this booking — cursor is free
    if (b.check_out > cursor) cursor = b.check_out; // covered — jump past it
  }
  return cursor;
}

// Does [checkIn, checkOut) overlap any existing stay? check_out is exclusive, so
// back-to-back stays don't conflict (mirrors findConflict in reservations.ts).
export function windowConflicts(
  reservations: { check_in: string; check_out: string }[],
  checkIn: string,
  checkOut: string,
): boolean {
  return reservations.some(
    (r) => r.check_in < checkOut && r.check_out > checkIn,
  );
}

/* ---------- needs extraction ---------- */

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

export function parseNeeds(lead: Lead): LeadNeeds {
  const e = (lead.enrichment ?? {}) as Record<string, unknown>;
  const checkIn = lead.desired_check_in;
  const checkOut = lead.desired_check_out;
  const nights =
    checkIn && checkOut ? Math.max(0, daysBetween(checkOut, checkIn)) : null;
  return {
    checkIn,
    checkOut,
    nights,
    budgetMonthly: num(e.budget_monthly),
    occupants: num(e.occupants),
    hasPets: bool(e.has_pets),
    profession: lead.profession,
    profileSummary: lead.profile_summary,
    signalCount: Array.isArray(e.signals) ? e.signals.length : 0,
  };
}

/* ---------- per-factor scorers (return null = "can't tell, drop it") ---------- */

// The headline factor: how promptly the lead's move-in fills this property's next
// opening. Booked-over-their-window is the worst case; moving in within a week of
// the vacancy is ideal; a long idle gap (especially past max_vacancy_days) is weak.
function scoreAvailability(
  needs: LeadNeeds,
  nextFree: string,
  conflicts: boolean,
  maxVacancy: number | null,
): { score: number; detail: string } | null {
  if (!needs.checkIn) return null;
  if (conflicts)
    return { score: 8, detail: "Wanted dates overlap an existing booking" };
  const gap = Math.max(0, daysBetween(needs.checkIn, nextFree));
  if (gap <= 7)
    return { score: 100, detail: `Moves in as the unit opens (${gap}d gap)` };
  let score = 100 - (gap - 7) * 1.5;
  if (maxVacancy != null && gap > maxVacancy) score = Math.min(score, 25);
  return {
    score: clamp(score, 5, 100),
    detail: `${gap}-day idle gap before move-in${maxVacancy != null && gap > maxVacancy ? ` (over ${maxVacancy}d limit)` : ""}`,
  };
}

// Core MTR fit. 30+ nights is the product; below the operator's min-stay is a poor
// fit and scored hard down.
function scoreStay(
  needs: LeadNeeds,
  minStayNights: number | null,
): { score: number; detail: string } | null {
  if (needs.nights == null) return null;
  const n = needs.nights;
  const minStay = minStayNights ?? 30;
  if (n < minStay)
    return {
      score: clamp((n / minStay) * 45, 5, 45),
      detail: `${n} nights — under the ${minStay}-night minimum`,
    };
  if (n >= 30) return { score: 100, detail: `${n}-night stay (strong MTR fit)` };
  // minStay < 30 and minStay <= n < 30: ramp 70→99
  const t = (n - minStay) / (30 - minStay);
  return { score: clamp(70 + t * 29, 70, 99), detail: `${n}-night stay` };
}

// The monthly floor mirrors floorPriceFor (lead-context.ts), inlined to keep this
// module pure: explicit per-property floor, else list rent minus the max discount.
function floorPrice(property: Property, maxDiscountPct: number | null): number | null {
  if (property.floor_price != null) return property.floor_price;
  if (property.monthly_rent == null) return null;
  const pct = maxDiscountPct ?? 0;
  return Math.round(property.monthly_rent * (1 - pct / 100));
}

function scoreBudget(
  needs: LeadNeeds,
  property: Property,
  maxDiscountPct: number | null,
): { score: number; detail: string } | null {
  const budget = needs.budgetMonthly;
  const rent = property.monthly_rent;
  if (budget == null || rent == null) return null;
  if (budget >= rent)
    return { score: 100, detail: `Budget $${budget} meets the $${rent} rent` };
  const floor = floorPrice(property, maxDiscountPct) ?? rent;
  if (budget >= floor) {
    const t = (budget - floor) / Math.max(1, rent - floor);
    return {
      score: clamp(55 + t * 40, 55, 95),
      detail: `Budget $${budget} vs $${rent} rent (within discount range)`,
    };
  }
  return {
    score: clamp((budget / floor) * 50, 5, 50),
    detail: `Budget $${budget} below the $${floor} floor`,
  };
}

const NO_PETS = /no pets|pet[-\s]?free|no animals/i;

function scoreCapacity(
  needs: LeadNeeds,
  property: Property,
): { score: number; detail: string } | null {
  const occ = needs.occupants;
  const cap = property.max_guests;
  let score: number | null = null;
  let detail = "";
  if (occ != null && cap != null) {
    if (occ <= cap) {
      score = 100;
      detail = `${occ} of ${cap} guests`;
    } else if (occ === cap + 1) {
      score = 35;
      detail = `${occ} guests, ${cap}-guest capacity (one over)`;
    } else {
      score = 10;
      detail = `${occ} guests exceed the ${cap}-guest capacity`;
    }
  } else if (needs.hasPets != null) {
    // Only pet info — a weak standalone signal.
    score = needs.hasPets ? 70 : 90;
    detail = needs.hasPets ? "Bringing a pet" : "No pets";
  }
  if (score == null) return null;
  if (needs.hasPets === true && property.house_rules && NO_PETS.test(property.house_rules)) {
    score = Math.min(score, 30);
    detail += " · pet vs no-pet rule";
  }
  return { score, detail };
}

const TRAVELING_PRO =
  /nurse|travel|contractor|reloc|locum|physician|therap|engineer|consult|military|technician|pilot/i;

function scoreTenant(needs: LeadNeeds): { score: number; detail: string } | null {
  const hasProfile =
    needs.profession || (needs.profileSummary?.length ?? 0) > 0 || needs.signalCount > 0;
  if (!hasProfile) return null;
  let score = 50;
  const bits: string[] = [];
  if (needs.profession && TRAVELING_PRO.test(needs.profession)) {
    score += 35;
    bits.push(needs.profession);
  } else if (needs.profession) {
    score += 15;
    bits.push(needs.profession);
  }
  if ((needs.profileSummary?.length ?? 0) > 60) {
    score += 10;
    bits.push("detailed inquiry");
  }
  if (needs.signalCount >= 2) score += 5;
  return {
    score: clamp(score),
    detail: bits.length ? bits.join(" · ") : "Profile from inquiry",
  };
}

/* ---------- assembly ---------- */

// Build the matrix for one lead against one property. Returns null when no factor
// could be scored (nothing to say). `conflicts`/`nextFree` come from the matcher,
// which has the property's reservations in hand.
export function leadMatrix(args: {
  needs: LeadNeeds;
  property: Property;
  nextFree: string;
  conflicts: boolean;
  settings: Settings;
}): MatrixResult | null {
  const { needs, property, nextFree, conflicts, settings } = args;
  const raw: Partial<Record<MatrixFactorKey, { score: number; detail: string }>> = {
    availability: scoreAvailability(needs, nextFree, conflicts, settings.max_vacancy_days) ?? undefined,
    stay: scoreStay(needs, settings.min_stay_nights) ?? undefined,
    budget: scoreBudget(needs, property, settings.max_discount_pct) ?? undefined,
    capacity: scoreCapacity(needs, property) ?? undefined,
    tenant: scoreTenant(needs) ?? undefined,
  };

  const factors: MatrixFactor[] = [];
  for (const key of Object.keys(WEIGHTS) as MatrixFactorKey[]) {
    const r = raw[key];
    if (!r) continue;
    factors.push({ key, label: LABELS[key], weight: WEIGHTS[key], score: r.score, detail: r.detail });
  }
  if (factors.length === 0) return null;

  const totalW = factors.reduce((s, f) => s + f.weight, 0);
  const overall = Math.round(
    factors.reduce((s, f) => s + f.score * f.weight, 0) / totalW,
  );
  return {
    overall,
    tier: tierFromScore(overall),
    factors,
    propertyId: property.id,
    propertyName: property.name,
    nextFree,
  };
}
