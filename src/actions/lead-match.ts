"use server";

import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { listProperties } from "@/actions/properties";
import { getSettings } from "@/actions/settings";
import {
  leadMatrix,
  nextFreeFromList,
  parseNeeds,
  windowConflicts,
  type MatrixResult,
} from "@/lib/lead-matrix";
import type { Lead, Property, Settings } from "@/lib/types";

type ResvRow = { property_id: string; check_in: string; check_out: string };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// All of an owner's reservations, grouped by property — one query feeds every
// property's next-vacancy + conflict checks (no per-property round trips).
async function loadReservationsByProperty(
  owner: string,
): Promise<Map<string, ResvRow[]>> {
  const { data } = await supabase
    .from("reservations")
    .select("property_id, check_in, check_out")
    .eq("owner_id", owner);
  const byProp = new Map<string, ResvRow[]>();
  for (const r of (data ?? []) as ResvRow[]) {
    const list = byProp.get(r.property_id);
    if (list) list.push(r);
    else byProp.set(r.property_id, [r]);
  }
  return byProp;
}

// Score one lead against every property, best first. Ties break toward the lead's
// already-assigned property so we don't reshuffle a manual assignment for nothing.
function rankMatches(
  lead: Lead,
  properties: Property[],
  byProp: Map<string, ResvRow[]>,
  nextFreeByProp: Map<string, string>,
  settings: Settings,
): MatrixResult[] {
  const needs = parseNeeds(lead);
  const results: MatrixResult[] = [];
  for (const p of properties) {
    const resv = byProp.get(p.id) ?? [];
    const conflicts =
      !!(needs.checkIn && needs.checkOut) &&
      windowConflicts(resv, needs.checkIn, needs.checkOut);
    const m = leadMatrix({
      needs,
      property: p,
      nextFree: nextFreeByProp.get(p.id) ?? today(),
      conflicts,
      settings,
    });
    if (m) results.push(m);
  }
  results.sort(
    (a, b) =>
      b.overall - a.overall ||
      (a.propertyId === lead.property_id
        ? -1
        : b.propertyId === lead.property_id
          ? 1
          : 0),
  );
  return results;
}

// The best-fit match per lead, keyed by lead id. Computed live (no persistence) so
// it always reflects the current calendar. Returns {} when there are no properties.
export async function matchLeads(
  leads: Lead[],
): Promise<Record<string, MatrixResult>> {
  if (leads.length === 0) return {};
  const owner = await currentOwner();
  const [properties, settings] = await Promise.all([
    listProperties(),
    getSettings(),
  ]);
  if (properties.length === 0) return {};

  const byProp = await loadReservationsByProperty(owner);
  const from = today();
  const nextFreeByProp = new Map<string, string>();
  for (const p of properties)
    nextFreeByProp.set(p.id, nextFreeFromList(byProp.get(p.id) ?? [], from));

  const out: Record<string, MatrixResult> = {};
  for (const lead of leads) {
    const best = rankMatches(lead, properties, byProp, nextFreeByProp, settings)[0];
    if (best) out[lead.id] = best;
  }
  return out;
}

// Full ranked breakdown for one lead (detail view): the best fit first, with every
// scorable property behind it.
export async function matchLead(leadId: string): Promise<MatrixResult[]> {
  const owner = await currentOwner();
  const { data } = await supabase
    .from("leads")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", leadId)
    .maybeSingle();
  if (!data) return [];
  const lead = data as Lead;

  const [properties, settings] = await Promise.all([
    listProperties(),
    getSettings(),
  ]);
  if (properties.length === 0) return [];

  const byProp = await loadReservationsByProperty(owner);
  const from = today();
  const nextFreeByProp = new Map<string, string>();
  for (const p of properties)
    nextFreeByProp.set(p.id, nextFreeFromList(byProp.get(p.id) ?? [], from));

  return rankMatches(lead, properties, byProp, nextFreeByProp, settings);
}
