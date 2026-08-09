"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { trustedOwner } from "@/lib/trusted-owner";
import {
  createSubscriptionLink,
  resolveEntityStripe,
  stripeConfigured,
} from "@/lib/stripe";
import type { Property, Reservation } from "@/lib/types";

export interface CheckoutResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export async function isStripeReady(): Promise<boolean> {
  return stripeConfigured();
}

// Generate a Stripe subscription Payment Link for a reservation: monthly rent
// recurring, with cleaning + pet fees on the first invoice. Saves the URL to
// the reservation's checkout_url (which {stripe_checkout_link} renders from).
export async function generateCheckoutLink(
  reservationId: string,
  ownerId?: string,
): Promise<CheckoutResult> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
  const { data: resRow } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  const reservation = resRow as Reservation | null;
  if (!reservation) return { ok: false, error: "Reservation not found." };

  let property: Property | null = null;
  if (reservation.property_id) {
    const { data } = await supabase
      .from("properties")
      .select("name, entity, monthly_rent, cleaning_fee, pet_fee")
      .eq("owner_id", owner)
      .eq("id", reservation.property_id)
      .maybeSingle();
    property = (data as Property) ?? null;
  }

  // Use this owner's entity Stripe account (falls back to the global key).
  const ctx = await resolveEntityStripe(owner, property?.entity ?? null);
  if (!ctx)
    return {
      ok: false,
      error: "No Stripe account configured for this entity (set one in Settings → Entities).",
    };

  // Prefer the reservation's snapshot, fall back to the property's current value.
  const monthly = reservation.monthly_rent ?? property?.monthly_rent ?? null;
  if (monthly == null || monthly <= 0)
    return { ok: false, error: "Set a monthly rent on this reservation first." };
  const cleaning = reservation.cleaning_fee ?? property?.cleaning_fee ?? 0;
  const pet = reservation.pet_fee ?? property?.pet_fee ?? 0;
  const propName = property?.name ?? "your stay";

  const res = await createSubscriptionLink(ctx.stripe, {
    monthlyCents: Math.round(monthly * 100),
    productName: `Monthly rent — ${propName}`,
    oneTime: [
      { name: `Cleaning fee — ${propName}`, cents: Math.round(cleaning * 100) },
      { name: `Pet fee — ${propName}`, cents: Math.round(pet * 100) },
    ],
    metadata: { reservation_id: reservation.id, owner_id: owner },
  });
  if (res.error || !res.url) return { ok: false, error: res.error ?? "Failed to create link." };

  const { error } = await supabase
    .from("reservations")
    .update({ checkout_url: res.url })
    .eq("owner_id", owner)
    .eq("id", reservationId);
  if (error) return { ok: false, error: error.message };

  revalidatePath(`/reservations/${reservationId}`);
  return { ok: true, url: res.url };
}
