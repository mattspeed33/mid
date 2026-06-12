"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { logEvent } from "@/actions/events";
import { getSettings } from "@/actions/settings";
import { formatMoney } from "@/lib/format";
import type { Entity, ReviewRow, Transaction } from "@/lib/types";

export interface TxnFilters {
  from?: string; // ISO date inclusive
  to?: string; // ISO date inclusive
  propertyId?: string;
  entity?: Entity;
}

export async function listTransactions(
  filters: TxnFilters = {},
): Promise<Transaction[]> {
  const owner = await currentOwner();
  let q = supabase.from("transactions").select("*").eq("owner_id", owner);
  if (filters.from) q = q.gte("date", filters.from);
  if (filters.to) q = q.lte("date", filters.to);
  if (filters.propertyId) q = q.eq("property_id", filters.propertyId);
  if (filters.entity) q = q.eq("entity", filters.entity);
  const { data, error } = await q
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Transaction[];
}

// Given parsed rows, returns the indices of those that already exist
// (matched on date + payee + amount). Used to warn before importing.
export async function findDuplicates(
  rows: { date: string; payee: string; amount: number }[],
): Promise<number[]> {
  if (rows.length === 0) return [];

  const owner = await currentOwner();
  const dates = Array.from(new Set(rows.map((r) => r.date)));
  const { data, error } = await supabase
    .from("transactions")
    .select("date, payee, amount")
    .eq("owner_id", owner)
    .in("date", dates);
  if (error) throw new Error(error.message);

  const existing = new Set(
    (data ?? []).map(
      (r) => `${r.date}|${r.payee}|${Number(r.amount).toFixed(2)}`,
    ),
  );

  const dupes: number[] = [];
  rows.forEach((r, i) => {
    const key = `${r.date}|${r.payee}|${r.amount.toFixed(2)}`;
    if (existing.has(key)) dupes.push(i);
  });
  return dupes;
}

// Inserts the reviewed rows. `entity` is derived from each row's assigned
// property; property-less rows fall back to the configured default entity.
// Returns the number of rows written.
export async function saveTransactions(
  rows: ReviewRow[],
  source: string,
): Promise<number> {
  if (rows.length === 0) return 0;

  const owner = await currentOwner();
  const propertyIds = Array.from(
    new Set(rows.map((r) => r.property_id).filter((id): id is string => !!id)),
  );

  const entityByProperty = new Map<string, Entity>();
  if (propertyIds.length) {
    const { data, error } = await supabase
      .from("properties")
      .select("id, entity")
      .eq("owner_id", owner)
      .in("id", propertyIds);
    if (error) throw new Error(error.message);
    for (const p of data ?? []) {
      entityByProperty.set(p.id as string, p.entity as Entity);
    }
  }

  const defaultEntity = (await getSettings()).default_entity;

  const payload = rows.map((r) => ({
    owner_id: owner,
    date: r.date,
    payee: r.payee,
    amount: r.amount,
    transaction_type: r.transaction_type,
    reference: r.reference,
    category: r.category,
    property_id: r.property_id,
    entity: r.property_id
      ? (entityByProperty.get(r.property_id) ?? defaultEntity)
      : defaultEntity,
    balance: r.balance,
    source,
  }));

  const { error } = await supabase.from("transactions").insert(payload);
  if (error) throw new Error(error.message);

  revalidatePath("/transactions");
  revalidatePath("/");
  return payload.length;
}

// Inline edits to a saved transaction (category / property reassignment).
export async function updateTransaction(
  id: string,
  patch: Partial<
    Pick<Transaction, "category" | "property_id" | "notes" | "entity">
  >,
): Promise<void> {
  const owner = await currentOwner();
  // Keep entity consistent if the property changed.
  if ("property_id" in patch) {
    if (patch.property_id) {
      const { data } = await supabase
        .from("properties")
        .select("entity")
        .eq("owner_id", owner)
        .eq("id", patch.property_id)
        .maybeSingle();
      patch.entity = (data?.entity as Entity) ?? null;
    } else {
      patch.entity = null;
    }
  }
  const { error } = await supabase
    .from("transactions")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/transactions");
  revalidatePath("/");
}

// ---------- V2: reconciliation ----------

// Income transactions that could be the payout for a reservation: same
// property (if the reservation's property is set), positive amount, dated near
// the stay (check_in - 7d .. check_out + 30d), and not already linked elsewhere.
export async function listCandidatePayouts(
  reservationId: string,
): Promise<Transaction[]> {
  const owner = await currentOwner();
  const { data: res, error: re } = await supabase
    .from("reservations")
    .select("property_id, check_in, check_out")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  if (re) throw new Error(re.message);
  if (!res) return [];

  const from = new Date(new Date(res.check_in).getTime() - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const to = new Date(new Date(res.check_out).getTime() + 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  let q = supabase
    .from("transactions")
    .select("*")
    .eq("owner_id", owner)
    .gt("amount", 0)
    .gte("date", from)
    .lte("date", to)
    .or(`reservation_id.is.null,reservation_id.eq.${reservationId}`);
  if (res.property_id) q = q.eq("property_id", res.property_id);

  const { data, error } = await q.order("date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Transaction[];
}

// Link (or unlink with reservationId = null) a payout transaction to a reservation.
export async function linkPayout(
  transactionId: string,
  reservationId: string | null,
): Promise<void> {
  // Capture the payout (and, when unlinking, the reservation it's leaving) so
  // the activity log can describe what happened on the affected reservation.
  const owner = await currentOwner();
  const { data: txn } = await supabase
    .from("transactions")
    .select("payee, amount, reservation_id")
    .eq("owner_id", owner)
    .eq("id", transactionId)
    .maybeSingle();

  const { error } = await supabase
    .from("transactions")
    .update({ reservation_id: reservationId })
    .eq("owner_id", owner)
    .eq("id", transactionId);
  if (error) throw new Error(error.message);

  if (txn) {
    const summary = `${txn.payee} · ${formatMoney(Number(txn.amount))}`;
    if (reservationId) {
      await logEvent({
        recordType: "reservation",
        recordId: reservationId,
        verb: "linked",
        detail: `Linked payout — ${summary}`,
      });
    } else if (txn.reservation_id) {
      await logEvent({
        recordType: "reservation",
        recordId: txn.reservation_id as string,
        verb: "unlinked",
        detail: `Unlinked payout — ${summary}`,
      });
    }
  }

  revalidatePath("/transactions");
  if (reservationId) revalidatePath(`/reservations/${reservationId}`);
  if (txn?.reservation_id)
    revalidatePath(`/reservations/${txn.reservation_id}`);
  revalidatePath("/reservations");
}

// Transactions already linked to a reservation (its payouts).
export async function listLinkedPayouts(
  reservationId: string,
): Promise<Transaction[]> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("owner_id", owner)
    .eq("reservation_id", reservationId)
    .order("date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Transaction[];
}
