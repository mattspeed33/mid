import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { revalidatePath } from "next/cache";
import { listStripeContexts } from "@/lib/stripe";
import { supabase } from "@/lib/supabase";
import { logEvent } from "@/actions/events";
import { formatMoney } from "@/lib/format";
import { buildMonthlyPlan } from "@/lib/pricing";
import { notifySlackPayment } from "@/lib/slack-notify";

export const dynamic = "force-dynamic";

// Stripe webhook. Two loops:
//  - checkout.session.completed → reshape the subscription into a schedule that
//    bills full months then a single prorated final charge, then cancels — so a
//    45-day stay is one full month + ~half a month, never two full months.
//  - invoice.paid → record the charge as an income transaction linked to the
//    reservation (deduped by invoice id), feeding reconciliation + the dashboard.

interface ReservationRow {
  id: string;
  owner_id: string;
  check_in: string;
  check_out: string;
  monthly_rent: number | null;
  property_id: string | null;
  guest_name: string | null;
}

// Session-less: the reservation is resolved by the id stored in the
// subscription metadata, and carries its own owner_id for stamping downstream
// rows (the transaction + events) into the right tenant.
async function reservationForSubscription(
  stripe: Stripe,
  subscriptionId: string | null,
): Promise<ReservationRow | null> {
  if (!subscriptionId) return null;
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const reservationId = sub.metadata?.reservation_id;
  // Both misses below used to return null and let the handler no-op with a 200,
  // so a payment could be verified, accepted, and then silently dropped with no
  // trace anywhere. Say so — this is the difference between "no event arrived"
  // and "the event arrived and we couldn't place it".
  if (!reservationId) {
    console.warn(
      `[stripe] subscription ${subscriptionId} has no reservation_id metadata — payment not recorded`,
    );
    return null;
  }
  const { data } = await supabase
    .from("reservations")
    .select("id, owner_id, check_in, check_out, monthly_rent, property_id, guest_name")
    .eq("id", reservationId)
    .maybeSingle();
  if (!data) {
    console.warn(
      `[stripe] subscription ${subscriptionId} points at reservation ${reservationId}, which no longer exists`,
    );
    return null;
  }
  return data as ReservationRow;
}

// Turn the subscription (created by the Payment Link, first month + fees already
// paid) into a schedule: N full-month cycles, then one prorated cycle for the
// leftover days, then cancel. The first full month is the booking payment.
async function scheduleStayBilling(
  stripe: Stripe,
  subId: string,
  r: ReservationRow,
): Promise<string> {
  const sub = await stripe.subscriptions.retrieve(subId);
  const item = sub.items.data[0];
  const rentPriceId = item.price.id;
  const currency = item.price.currency;
  const plan = buildMonthlyPlan(r.monthly_rent, r.check_in, r.check_out);

  const schedule = await stripe.subscriptionSchedules.create({
    from_subscription: subId,
  });

  const phases: Stripe.SubscriptionScheduleUpdateParams.Phase[] = [
    {
      items: [{ price: rentPriceId, quantity: 1 }],
      duration: { interval: "month", interval_count: plan.fullMonths },
    },
  ];
  if (plan.finalProrated > 0) {
    const finalPrice = await stripe.prices.create({
      currency,
      unit_amount: Math.round(plan.finalProrated * 100),
      recurring: { interval: "month" },
      product_data: { name: `Final month (prorated, ${plan.remainderDays} days)` },
    });
    phases.push({
      items: [{ price: finalPrice.id, quantity: 1 }],
      duration: { interval: "month", interval_count: 1 },
    });
  }

  await stripe.subscriptionSchedules.update(schedule.id, {
    end_behavior: "cancel",
    phases,
  });

  return plan.finalProrated > 0
    ? `Billing scheduled — ${plan.fullMonths} month(s) then ${formatMoney(plan.finalProrated)} prorated (${plan.remainderDays} days), ends ${r.check_out}`
    : `Billing scheduled — ${plan.fullMonths} month(s), ends ${r.check_out}`;
}

// Stamp the Stripe customer onto the reservation, once. Best-effort: a missing
// deep link is not worth failing a payment record over.
async function rememberCustomer(
  reservationId: string,
  customer: string | { id?: string } | null | undefined,
): Promise<void> {
  const id = typeof customer === "string" ? customer : customer?.id;
  if (!id) return;
  const { error } = await supabase
    .from("reservations")
    .update({ stripe_customer_id: id })
    .eq("id", reservationId)
    .is("stripe_customer_id", null);
  if (error) console.warn("[stripe] couldn't store customer id:", error.message);
}

export async function POST(req: Request) {
  const contexts = await listStripeContexts();
  if (contexts.length === 0) {
    return NextResponse.json({ error: "Stripe webhook not configured" }, { status: 500 });
  }

  const sig = req.headers.get("stripe-signature") ?? "";
  const payload = await req.text();

  // The event is signed by whichever entity's Stripe account sent it — try each
  // account's webhook secret; the one that verifies tells us which client to use.
  let event: Stripe.Event | null = null;
  let stripe: Stripe | null = null;
  for (const ctx of contexts) {
    try {
      event = ctx.stripe.webhooks.constructEvent(payload, sig, ctx.webhookSecret);
      stripe = ctx.stripe;
      break;
    } catch {
      /* try the next account */
    }
  }
  if (!event || !stripe) {
    // No configured account's secret verified this. Almost always means the
    // sending account has no endpoint here, or its stored signing secret is
    // stale — both otherwise invisible, so say which accounts we even tried.
    console.warn(
      `[stripe] signature did not verify against any of ${contexts.length} configured account(s)`,
    );
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const subId =
        typeof session.subscription === "string" ? session.subscription : null;
      const r = await reservationForSubscription(stripe, subId);
      // Remember who paid, so the reservation can deep-link to their Stripe
      // customer page. This is the first moment the customer exists.
      if (r) await rememberCustomer(r.id, session.customer);
      if (r && subId && r.check_out) {
        let detail: string;
        if (r.monthly_rent && r.monthly_rent > 0) {
          // Prorated schedule: full months + a prorated final, then cancel.
          detail = await scheduleStayBilling(stripe, subId, r);
        } else {
          // No rent on the reservation — just cap billing at the stay's end.
          const cancelAt = Math.floor(
            Date.parse(`${r.check_out}T12:00:00Z`) / 1000,
          );
          await stripe.subscriptions.update(subId, { cancel_at: cancelAt });
          detail = `Subscription started — ends ${r.check_out}`;
        }
        await logEvent({
          ownerId: r.owner_id,
          recordType: "reservation",
          recordId: r.id,
          verb: "paid",
          detail,
          actor: "Stripe",
        });
        await notifySlackPayment(r.owner_id, "scheduled", r.id, detail);
      }
    } else if (event.type === "invoice.paid") {
      const invoice = event.data.object as Stripe.Invoice & {
        subscription?: string | null;
      };
      const subId =
        typeof invoice.subscription === "string" ? invoice.subscription : null;
      const r = await reservationForSubscription(stripe, subId);
      const amount = (invoice.amount_paid ?? 0) / 100;
      if (r) await rememberCustomer(r.id, invoice.customer);
      if (r && amount > 0 && invoice.id) {
        // Mark the reservation paid (clears any prior failure on retry success).
        await supabase
          .from("reservations")
          .update({ payment_status: "paid" })
          .eq("id", r.id);
        revalidatePath("/");
        // Dedupe on the invoice id (webhook retries / duplicate events).
        const { data: existing } = await supabase
          .from("transactions")
          .select("id")
          .eq("owner_id", r.owner_id)
          .eq("reference", invoice.id)
          .limit(1);
        if (!existing?.length) {
          let entity: string | null = null;
          if (r.property_id) {
            const { data: prop } = await supabase
              .from("properties")
              .select("entity")
              .eq("owner_id", r.owner_id)
              .eq("id", r.property_id)
              .maybeSingle();
            entity = (prop?.entity as string) ?? null;
          }
          const paidAt = invoice.status_transitions?.paid_at ?? invoice.created;
          await supabase.from("transactions").insert({
            owner_id: r.owner_id,
            date: new Date((paidAt ?? Date.now() / 1000) * 1000)
              .toISOString()
              .slice(0, 10),
            payee: r.guest_name || "Stripe payment",
            amount,
            transaction_type: "Receive",
            category: "Income",
            reference: invoice.id,
            property_id: r.property_id,
            entity,
            source: "Stripe",
            reservation_id: r.id,
          });
          await logEvent({
            ownerId: r.owner_id,
            recordType: "reservation",
            recordId: r.id,
            verb: "paid",
            detail: `Payment received — ${formatMoney(amount)}`,
            actor: "Stripe",
          });
          // Inside the invoice-id dedupe block on purpose: Stripe retries
          // deliveries, and the transaction guard doubles as the Slack guard.
          await notifySlackPayment(
            r.owner_id,
            "received",
            r.id,
            `Payment received — ${formatMoney(amount)}`,
          );
          revalidatePath("/transactions");
          revalidatePath(`/reservations/${r.id}`);
          revalidatePath("/");
        }
      }
    } else if (event.type === "invoice.payment_failed") {
      const invoice = event.data.object as Stripe.Invoice & {
        subscription?: string | null;
      };
      const subId =
        typeof invoice.subscription === "string" ? invoice.subscription : null;
      const r = await reservationForSubscription(stripe, subId);
      if (r) {
        await supabase
          .from("reservations")
          .update({ payment_status: "failed" })
          .eq("id", r.id);
        await logEvent({
          ownerId: r.owner_id,
          recordType: "reservation",
          recordId: r.id,
          verb: "updated",
          field: "payment_status",
          detail: "Payment failed",
          actor: "Stripe",
        });
        await notifySlackPayment(r.owner_id, "failed", r.id, "Payment failed");
        revalidatePath("/");
      }
    }
  } catch (e) {
    console.error("stripe webhook handler error:", e);
    // 200 so Stripe doesn't hammer retries on our internal error.
    return NextResponse.json({ received: true, handled: false });
  }

  return NextResponse.json({ received: true });
}
