import "server-only";
import Stripe from "stripe";

// Thin Stripe adapter. Inert until STRIPE_SECRET_KEY is set (mirrors the email
// fail-soft pattern), so the app runs fine before payments are wired.

export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

// Raw Stripe client for the webhook (signature verification, subscription
// updates). Returns null when unconfigured.
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}

export interface PaymentLinkResult {
  url: string | null;
  id: string | null;
  error: string | null;
}

// Create a durable subscription Payment Link: a monthly recurring rent charge,
// with optional one-time fees (cleaning, pet) added to the FIRST invoice only.
// So the guest pays one month + fees today, then one month each cycle — never
// the whole lease upfront. (Capping to the stay length is done later via a
// webhook that sets cancel_at; without it the operator cancels at checkout.)
export async function createSubscriptionLink(args: {
  monthlyCents: number;
  productName: string;
  oneTime?: { name: string; cents: number }[];
  metadata?: Record<string, string>;
  currency?: string;
}): Promise<PaymentLinkResult> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { url: null, id: null, error: "Stripe not configured (no STRIPE_SECRET_KEY)." };
  if (!Number.isFinite(args.monthlyCents) || args.monthlyCents <= 0) {
    return { url: null, id: null, error: "Monthly rent must be greater than zero." };
  }
  const currency = args.currency ?? "usd";
  try {
    const stripe = new Stripe(key);
    const line_items: Stripe.PaymentLinkCreateParams.LineItem[] = [];

    // Recurring monthly rent.
    const rent = await stripe.prices.create({
      currency,
      unit_amount: Math.round(args.monthlyCents),
      recurring: { interval: "month" },
      product_data: { name: args.productName },
    });
    line_items.push({ price: rent.id, quantity: 1 });

    // One-time fees — Stripe adds these to the subscription's first invoice.
    for (const f of args.oneTime ?? []) {
      if (f.cents > 0) {
        const p = await stripe.prices.create({
          currency,
          unit_amount: Math.round(f.cents),
          product_data: { name: f.name },
        });
        line_items.push({ price: p.id, quantity: 1 });
      }
    }

    const link = await stripe.paymentLinks.create({
      line_items,
      metadata: args.metadata,
      subscription_data: args.metadata ? { metadata: args.metadata } : undefined,
    });
    return { url: link.url, id: link.id, error: null };
  } catch (e) {
    return { url: null, id: null, error: e instanceof Error ? e.message : String(e) };
  }
}
