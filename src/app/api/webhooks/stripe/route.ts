import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { revalidatePath } from "next/cache";
import { listStripeContexts } from "@/lib/stripe";
import { supabase } from "@/lib/supabase";
import { logEvent } from "@/actions/events";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

// Stripe webhook. Two loops:
//  - checkout.session.completed → cap the subscription to the stay (cancel_at =
//    reservation checkout date), so it never bills past the stay.
//  - invoice.paid → record the charge as an income transaction linked to the
//    reservation (deduped by invoice id), feeding reconciliation + the dashboard.

async function reservationForSubscription(
  stripe: Stripe,
  subscriptionId: string | null,
): Promise<{ id: string; check_out: string; property_id: string | null; guest_name: string | null } | null> {
  if (!subscriptionId) return null;
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const reservationId = sub.metadata?.reservation_id;
  if (!reservationId) return null;
  const { data } = await supabase
    .from("reservations")
    .select("id, check_out, property_id, guest_name")
    .eq("id", reservationId)
    .maybeSingle();
  return (data as {
    id: string;
    check_out: string;
    property_id: string | null;
    guest_name: string | null;
  }) ?? null;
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
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const subId =
        typeof session.subscription === "string" ? session.subscription : null;
      const r = await reservationForSubscription(stripe, subId);
      if (r && subId && r.check_out) {
        // End the subscription at the stay's checkout date.
        const cancelAt = Math.floor(
          Date.parse(`${r.check_out}T12:00:00Z`) / 1000,
        );
        await stripe.subscriptions.update(subId, { cancel_at: cancelAt });
        await logEvent({
          recordType: "reservation",
          recordId: r.id,
          verb: "paid",
          detail: `Subscription started — ends ${r.check_out}`,
          actor: "Stripe",
        });
      }
    } else if (event.type === "invoice.paid") {
      const invoice = event.data.object as Stripe.Invoice & {
        subscription?: string | null;
      };
      const subId =
        typeof invoice.subscription === "string" ? invoice.subscription : null;
      const r = await reservationForSubscription(stripe, subId);
      const amount = (invoice.amount_paid ?? 0) / 100;
      if (r && amount > 0 && invoice.id) {
        // Dedupe on the invoice id (webhook retries / duplicate events).
        const { data: existing } = await supabase
          .from("transactions")
          .select("id")
          .eq("reference", invoice.id)
          .limit(1);
        if (!existing?.length) {
          let entity: string | null = null;
          if (r.property_id) {
            const { data: prop } = await supabase
              .from("properties")
              .select("entity")
              .eq("id", r.property_id)
              .maybeSingle();
            entity = (prop?.entity as string) ?? null;
          }
          const paidAt = invoice.status_transitions?.paid_at ?? invoice.created;
          await supabase.from("transactions").insert({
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
            recordType: "reservation",
            recordId: r.id,
            verb: "paid",
            detail: `Payment received — ${formatMoney(amount)}`,
            actor: "Stripe",
          });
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
        await logEvent({
          recordType: "reservation",
          recordId: r.id,
          verb: "deleted",
          detail: "Payment failed",
          actor: "Stripe",
        });
      }
    }
  } catch (e) {
    console.error("stripe webhook handler error:", e);
    // 200 so Stripe doesn't hammer retries on our internal error.
    return NextResponse.json({ received: true, handled: false });
  }

  return NextResponse.json({ received: true });
}
