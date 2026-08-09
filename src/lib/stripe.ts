import "server-only";
import Stripe from "stripe";
import { supabase } from "@/lib/supabase";
import { decryptSecret } from "@/lib/crypto";
import type { Entity } from "@/lib/types";

// Thin Stripe adapter. Each entity (LLC) can have its own Stripe account; the
// global STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET env vars are the fallback.
// Inert until at least one is configured.

export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

/* ---------- dashboard deep links ---------- */

// Which Stripe mode an entity's key is in, without constructing a client or
// making a request — the dashboard URL for a test-mode object needs a /test/
// segment, and a live link into a test account just 404s.
export async function stripeAccountMode(
  owner: string,
  entity: Entity | null,
): Promise<"live" | "test" | null> {
  let secretKey = process.env.STRIPE_SECRET_KEY ?? null;
  if (entity) {
    const { data } = await supabase
      .from("entity_prefs")
      .select("stripe_secret_key")
      .eq("owner_id", owner)
      .eq("entity", entity)
      .maybeSingle();
    if (data?.stripe_secret_key) {
      try {
        secretKey = decryptSecret(data.stripe_secret_key as string);
      } catch {
        // Encrypted under a rotated key — fall back to the env account rather
        // than breaking the page over a dashboard link.
      }
    }
  }
  if (!secretKey) return null;
  if (secretKey.startsWith("sk_test") || secretKey.startsWith("rk_test")) return "test";
  return "live";
}

export function customerDashboardUrl(
  customerId: string,
  mode: "live" | "test",
): string {
  return mode === "test"
    ? `https://dashboard.stripe.com/test/customers/${customerId}`
    : `https://dashboard.stripe.com/customers/${customerId}`;
}

// Resolve the Stripe client (and that account's webhook secret) for one owner's
// entity: the entity's own keys if set, else the global env fallback.
export async function resolveEntityStripe(
  owner: string,
  entity: Entity | null,
): Promise<{ stripe: Stripe; webhookSecret: string | null } | null> {
  let secretKey = process.env.STRIPE_SECRET_KEY ?? null;
  let webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? null;
  if (entity) {
    const { data } = await supabase
      .from("entity_prefs")
      .select("stripe_secret_key, stripe_webhook_secret")
      .eq("owner_id", owner)
      .eq("entity", entity)
      .maybeSingle();
    if (data?.stripe_secret_key) {
      secretKey = decryptSecret(data.stripe_secret_key as string);
      webhookSecret = data.stripe_webhook_secret
        ? decryptSecret(data.stripe_webhook_secret as string)
        : webhookSecret;
    }
  }
  if (!secretKey) return null;
  return { stripe: new Stripe(secretKey), webhookSecret };
}

// Every configured Stripe account (entity keys + env fallback), de-duped by
// webhook secret — used by the webhook to find which account signed an event.
export async function listStripeContexts(): Promise<
  { stripe: Stripe; webhookSecret: string }[]
> {
  const out: { stripe: Stripe; webhookSecret: string }[] = [];
  const seen = new Set<string>();
  const add = (sk?: string | null, wh?: string | null) => {
    if (sk && wh && !seen.has(wh)) {
      out.push({ stripe: new Stripe(sk), webhookSecret: wh });
      seen.add(wh);
    }
  };
  add(process.env.STRIPE_SECRET_KEY, process.env.STRIPE_WEBHOOK_SECRET);
  try {
    const { data } = await supabase
      .from("entity_prefs")
      .select("entity, stripe_secret_key, stripe_webhook_secret");
    for (const row of data ?? []) {
      // Per-row, deliberately. decryptSecret throws on a value encrypted under a
      // different TOKEN_ENC_KEY, and one bad row used to abort this whole loop —
      // which silently dropped EVERY entity's Stripe account, so every incoming
      // webhook failed signature verification at once with no obvious cause.
      // One undecryptable entity should cost that entity, not all of them.
      try {
        add(
          row.stripe_secret_key
            ? decryptSecret(row.stripe_secret_key as string)
            : null,
          row.stripe_webhook_secret
            ? decryptSecret(row.stripe_webhook_secret as string)
            : null,
        );
      } catch (err) {
        console.warn(
          `listStripeContexts: skipping entity "${row.entity}" — its stored keys could not be decrypted (TOKEN_ENC_KEY rotated?):`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  } catch (err) {
    console.warn("listStripeContexts failed to read entity_prefs:", err);
  }
  return out;
}

export interface PaymentLinkResult {
  url: string | null;
  id: string | null;
  error: string | null;
}

// Create a durable subscription Payment Link: a monthly recurring rent charge,
// with optional one-time fees (cleaning, pet) added to the FIRST invoice only.
// So the guest pays one month + fees today, then one month each cycle — never
// the whole lease upfront. On checkout the webhook reshapes the subscription
// into a schedule that bills full months then a single prorated final charge
// (for any leftover days) and cancels — so the stay total is exact.
export async function createSubscriptionLink(
  stripe: Stripe,
  args: {
    monthlyCents: number;
    productName: string;
    oneTime?: { name: string; cents: number }[];
    metadata?: Record<string, string>;
    currency?: string;
  },
): Promise<PaymentLinkResult> {
  if (!Number.isFinite(args.monthlyCents) || args.monthlyCents <= 0) {
    return { url: null, id: null, error: "Monthly rent must be greater than zero." };
  }
  const currency = args.currency ?? "usd";
  try {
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
