import "server-only";
import Stripe from "stripe";

// Thin Stripe adapter. Inert until STRIPE_SECRET_KEY is set (mirrors the email
// fail-soft pattern), so the app runs fine before payments are wired.

export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

export interface PaymentLinkResult {
  url: string | null;
  id: string | null;
  error: string | null;
}

// Create a durable Payment Link (no expiry, unlike Checkout Sessions) for a
// one-off amount. Creates an inline Price + Product, then the link.
export async function createPaymentLink(args: {
  amountCents: number;
  productName: string;
  metadata?: Record<string, string>;
  currency?: string;
}): Promise<PaymentLinkResult> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return { url: null, id: null, error: "Stripe not configured (no STRIPE_SECRET_KEY)." };
  if (!Number.isFinite(args.amountCents) || args.amountCents <= 0) {
    return { url: null, id: null, error: "Amount must be greater than zero." };
  }
  try {
    const stripe = new Stripe(key);
    const price = await stripe.prices.create({
      currency: args.currency ?? "usd",
      unit_amount: Math.round(args.amountCents),
      product_data: { name: args.productName },
    });
    const link = await stripe.paymentLinks.create({
      line_items: [{ price: price.id, quantity: 1 }],
      metadata: args.metadata,
    });
    return { url: link.url, id: link.id, error: null };
  } catch (e) {
    return { url: null, id: null, error: e instanceof Error ? e.message : String(e) };
  }
}
