"use server";

import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { formatDate, formatMoney } from "@/lib/format";
import { FIELD_LABELS } from "@/lib/field-labels";

export type RecordType = "property" | "reservation" | "lead";

export interface RecordEvent {
  id: string;
  record_type: RecordType;
  record_id: string;
  actor: string;
  verb: string;
  field: string | null;
  detail: string | null;
  created_at: string;
}

// Append one event. Logging must never break the action it accompanies, so all
// failures (including the table not existing before the migration is applied)
// are swallowed with a warning.
export async function logEvent(e: {
  recordType: RecordType;
  recordId: string;
  verb: string;
  detail?: string;
  field?: string;
  actor?: string;
  // Session-less callers (cron sync, automations) pass the owner explicitly,
  // since currentOwner() would throw without a request session.
  ownerId?: string;
}): Promise<void> {
  try {
    const owner = e.ownerId ?? (await currentOwner());
    const { error } = await supabase.from("record_events").insert({
      owner_id: owner,
      record_type: e.recordType,
      record_id: e.recordId,
      verb: e.verb,
      detail: e.detail ?? null,
      field: e.field ?? null,
      actor: e.actor ?? "You",
    });
    if (error) console.warn("logEvent skipped:", error.message);
  } catch (err) {
    console.warn("logEvent failed:", err);
  }
}

// Read a record's events, newest first. Returns [] if the table is missing
// (pre-migration) so the Activity tab degrades to its synthetic "Created" line.
export async function listEvents(
  recordType: RecordType,
  recordId: string,
  limit = 50,
): Promise<RecordEvent[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("record_events")
      .select("*")
      .eq("owner_id", owner)
      .eq("record_type", recordType)
      .eq("record_id", recordId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      console.warn("listEvents skipped:", error.message);
      return [];
    }
    return (data ?? []) as RecordEvent[];
  } catch (err) {
    console.warn("listEvents failed:", err);
    return [];
  }
}

/* ---------- patch → human summaries ---------- */

const MONEY_FIELDS = new Set([
  "monthly_rent",
  "mortgage_payment",
  "total_rent",
]);
const DATE_FIELDS = new Set(["check_in", "check_out"]);

function formatValue(field: string, value: unknown): string {
  if (value == null || value === "") return "—";
  if (MONEY_FIELDS.has(field) && typeof value === "number")
    return formatMoney(value);
  if (DATE_FIELDS.has(field) && typeof value === "string")
    return formatDate(value);
  return String(value);
}

// Turn an update patch into one summary string per changed field.
function summarizePatch(
  patch: Record<string, unknown>,
): { field: string; detail: string }[] {
  return Object.entries(patch).map(([field, value]) => {
    const label = FIELD_LABELS[field] ?? field;
    const cleared = value == null || value === "";
    return {
      field,
      detail: cleared
        ? `${label} cleared`
        : `${label} set to ${formatValue(field, value)}`,
    };
  });
}

// Log every field in an update patch as its own event (Attio-style granularity).
export async function logPatch(
  recordType: RecordType,
  recordId: string,
  patch: Record<string, unknown>,
  actor = "You",
  // Session-less callers must pass this. Without it logEvent falls through to
  // currentOwner(), throws, and swallows its own error — so every field event
  // from a webhook-driven update would vanish silently.
  ownerId?: string,
): Promise<void> {
  const entries = summarizePatch(patch);
  await Promise.all(
    entries.map((e) =>
      logEvent({
        recordType,
        recordId,
        verb: "updated",
        field: e.field,
        detail: e.detail,
        actor,
        ownerId,
      }),
    ),
  );
}
