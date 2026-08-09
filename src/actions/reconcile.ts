"use server";

import { revalidatePath } from "next/cache";
import type Stripe from "stripe";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { trustedOwner } from "@/lib/trusted-owner";
import { resolveEntityStripe } from "@/lib/stripe";
import { logEvent } from "@/actions/events";
import { formatMoney } from "@/lib/format";
import type { Property, Reservation } from "@/lib/types";

// Pull the truth from Stripe instead of waiting to be told it.
//
// The webhook is push-based and therefore lossy: an endpoint added after a
// payment, a single failed delivery, a rotated signing secret, and the app is
// permanently wrong with nothing to indicate it. That is exactly how a paid
// invoice ended up showing as unpaid.
//
// This reconciles the other direction — ask Stripe what actually happened for a
// reservation and write it down. Safe to run repeatedly: every write is keyed on
// the Stripe invoice id, so a second pass changes nothing.
//
// Deliberately READ-ONLY against Stripe. It never creates, cancels or reschedules
// anything; it only reports when the billing schedule looks wrong, because
// rewriting someone's subscription is not something a sync button should do
// quietly.

export interface ReconcileResult {
  ok: boolean;
  error?: string;
  /** Invoices newly recorded as income by this run. */
  imported: number;
  /** Paid invoices that were already recorded. */
  alreadyKnown: number;
  paidTotal: number;
  paymentStatus: "none" | "paid" | "failed" | null;
  /** Things the operator should look at, in plain language. */
  warnings: string[];
}

const EMPTY: ReconcileResult = {
  ok: true,
  imported: 0,
  alreadyKnown: 0,
  paidTotal: 0,
  paymentStatus: null,
  warnings: [],
};

export async function reconcileReservationPayments(
  reservationId: string,
  ownerId?: string,
): Promise<ReconcileResult> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();

  const { data: resRow } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  const reservation = resRow as Reservation | null;
  if (!reservation) return { ...EMPTY, ok: false, error: "Reservation not found." };

  let property: Property | null = null;
  if (reservation.property_id) {
    const { data } = await supabase
      .from("properties")
      .select("name, entity")
      .eq("owner_id", owner)
      .eq("id", reservation.property_id)
      .maybeSingle();
    property = (data as Property) ?? null;
  }

  const ctx = await resolveEntityStripe(owner, property?.entity ?? null);
  if (!ctx) {
    return {
      ...EMPTY,
      ok: false,
      error: `No Stripe account is configured for ${property?.entity ?? "this entity"}.`,
    };
  }

  const warnings: string[] = [];
  let subscriptions: Stripe.Subscription[] = [];
  try {
    // The reservation stores a payment-link URL, not a subscription id, so the
    // metadata we stamped at link creation is what ties them together.
    const found = await ctx.stripe.subscriptions.search({
      query: `metadata['reservation_id']:'${reservationId}'`,
      limit: 20,
    });
    subscriptions = found.data;
  } catch (e) {
    return {
      ...EMPTY,
      ok: false,
      error: `Couldn't reach Stripe: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  if (subscriptions.length === 0) {
    return {
      ...EMPTY,
      warnings: [
        reservation.checkout_url
          ? "No Stripe subscription found for this reservation — the guest may not have completed checkout yet."
          : "No payment link has been generated for this reservation yet.",
      ],
    };
  }

  let imported = 0;
  let alreadyKnown = 0;
  let paidTotal = 0;
  let anyPaid = false;
  let latestFailed = false;

  // The customer only exists once someone checks out, so this is often the
  // first chance to learn it — and it's what the dashboard deep link needs.
  const customerId = subscriptions
    .map((s) => (typeof s.customer === "string" ? s.customer : s.customer?.id))
    .find(Boolean);
  if (customerId && reservation.stripe_customer_id !== customerId) {
    const { error } = await supabase
      .from("reservations")
      .update({ stripe_customer_id: customerId })
      .eq("owner_id", owner)
      .eq("id", reservationId);
    // Don't fail the sync over a convenience link — but say so. A silent write
    // failure here is exactly how the column being missing went unnoticed.
    if (error) {
      console.warn("reconcile: couldn't store stripe_customer_id:", error.message);
      warnings.push(
        "Recorded the payments, but couldn't save the Stripe customer link — is the stripe_customer_id migration applied?",
      );
    }
  }

  for (const sub of subscriptions) {
    // A subscription that was never capped keeps billing past checkout. That's
    // the checkout.session.completed handler's job and it clearly didn't run.
    if (!sub.cancel_at && !sub.schedule && sub.status === "active") {
      warnings.push(
        "This subscription has no end date — it will keep billing past checkout. Regenerate the payment link, or set an end date in Stripe.",
      );
    }

    let invoices: Stripe.Invoice[] = [];
    try {
      const list = await ctx.stripe.invoices.list({ subscription: sub.id, limit: 100 });
      invoices = list.data;
    } catch (e) {
      warnings.push(
        `Couldn't read invoices for ${sub.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
      continue;
    }

    // Oldest first, so "latest" below really is the most recent attempt.
    const ordered = [...invoices].sort((a, b) => (a.created ?? 0) - (b.created ?? 0));
    for (const inv of ordered) {
      const amount = (inv.amount_paid ?? 0) / 100;
      if (inv.status === "paid" && amount > 0 && inv.id) {
        anyPaid = true;
        paidTotal += amount;
        const recorded = await recordInvoice(owner, reservation, property, inv, amount);
        if (recorded) imported += 1;
        else alreadyKnown += 1;
      }
    }

    const latest = ordered[ordered.length - 1];
    if (latest && (latest.status === "open" || latest.status === "uncollectible")) {
      // An open invoice past its due date is a real failure signal.
      const attempted = latest.attempt_count ?? 0;
      if (attempted > 0) latestFailed = true;
    }
  }

  // payment_status is the coarse Stripe-driven flag; "paid to date" is computed
  // from the linked transactions, so this only records the last known outcome.
  const paymentStatus = latestFailed ? "failed" : anyPaid ? "paid" : "none";
  if (reservation.payment_status !== paymentStatus) {
    await supabase
      .from("reservations")
      .update({ payment_status: paymentStatus })
      .eq("owner_id", owner)
      .eq("id", reservationId);
  }

  if (imported > 0) {
    await logEvent({
      ownerId: owner,
      recordType: "reservation",
      recordId: reservationId,
      verb: "paid",
      detail: `Synced from Stripe — ${imported} payment${imported === 1 ? "" : "s"}, ${formatMoney(paidTotal)}`,
      actor: "Stripe",
    });
  }

  revalidatePath(`/reservations/${reservationId}`);
  revalidatePath("/reservations");
  revalidatePath("/transactions");
  revalidatePath("/");

  return {
    ok: true,
    imported,
    alreadyKnown,
    paidTotal: Math.round(paidTotal * 100) / 100,
    paymentStatus,
    warnings,
  };
}

// Insert the income row for a paid invoice. Keyed on the Stripe invoice id, the
// same key the webhook dedupes on — so a webhook delivery and a manual sync can
// never both book the same money.
async function recordInvoice(
  owner: string,
  reservation: Reservation,
  property: Property | null,
  invoice: Stripe.Invoice,
  amount: number,
): Promise<boolean> {
  const { data: existing } = await supabase
    .from("transactions")
    .select("id")
    .eq("owner_id", owner)
    .eq("reference", invoice.id as string)
    .limit(1);
  if (existing?.length) return false;

  const paidAt = invoice.status_transitions?.paid_at ?? invoice.created;
  const { error } = await supabase.from("transactions").insert({
    owner_id: owner,
    date: new Date((paidAt ?? Date.now() / 1000) * 1000).toISOString().slice(0, 10),
    payee: reservation.guest_name || "Stripe payment",
    amount,
    transaction_type: "Receive",
    category: "Income",
    reference: invoice.id,
    property_id: reservation.property_id,
    entity: property?.entity ?? null,
    source: "Stripe",
    reservation_id: reservation.id,
  });
  if (error) {
    console.warn("reconcile: transaction insert failed:", error.message);
    return false;
  }
  return true;
}

// Sweep every reservation that could plausibly have Stripe activity. Called by
// the daily cron so a missed webhook heals itself instead of waiting to be
// noticed. Session-less: the cron has no operator.
export async function reconcileAllPayments(): Promise<{
  reservations: number;
  imported: number;
  errors: string[];
}> {
  const summary = { reservations: 0, imported: 0, errors: [] as string[] };
  const { data } = await supabase
    .from("reservations")
    .select("id, owner_id")
    .not("checkout_url", "is", null);

  for (const row of (data ?? []) as { id: string; owner_id: string }[]) {
    try {
      const res = await runReconcileAsOwner(row.owner_id, row.id);
      summary.reservations += 1;
      summary.imported += res.imported;
      if (res.error) summary.errors.push(`${row.id}: ${res.error}`);
    } catch (e) {
      summary.errors.push(`${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return summary;
}

// The cron has no session, so it opens a trusted context the same way the Slack
// route does before passing an explicit owner.
async function runReconcileAsOwner(
  owner: string,
  reservationId: string,
): Promise<ReconcileResult> {
  const { runAsOwner } = await import("@/lib/trusted-owner");
  return runAsOwner(owner, "cron:reconcile", () =>
    reconcileReservationPayments(reservationId, owner),
  );
}
