"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { createPaymentLink, stripeConfigured } from "@/lib/stripe";
import { formatDate } from "@/lib/format";
import type { Property, Reservation } from "@/lib/types";

export interface CheckoutResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export async function isStripeReady(): Promise<boolean> {
  return stripeConfigured();
}

// Generate a Stripe Payment Link for a reservation's exact total and save it to
// the reservation's checkout_url (which {stripe_checkout_link} renders from).
export async function generateCheckoutLink(
  reservationId: string,
): Promise<CheckoutResult> {
  if (!stripeConfigured())
    return { ok: false, error: "Stripe isn't configured yet (no API key)." };

  const { data: resRow } = await supabase
    .from("reservations")
    .select("*")
    .eq("id", reservationId)
    .maybeSingle();
  const reservation = resRow as Reservation | null;
  if (!reservation) return { ok: false, error: "Reservation not found." };
  if (reservation.total_rent == null || reservation.total_rent <= 0)
    return { ok: false, error: "Set a total on this reservation first." };

  let property: Property | null = null;
  if (reservation.property_id) {
    const { data } = await supabase
      .from("properties")
      .select("name")
      .eq("id", reservation.property_id)
      .maybeSingle();
    property = (data as Property) ?? null;
  }

  const name = `${property?.name ?? "Stay"} · ${formatDate(reservation.check_in)}–${formatDate(reservation.check_out)}`;
  const res = await createPaymentLink({
    amountCents: Math.round(reservation.total_rent * 100),
    productName: name,
    metadata: { reservation_id: reservation.id },
  });
  if (res.error || !res.url) return { ok: false, error: res.error ?? "Failed to create link." };

  const { error } = await supabase
    .from("reservations")
    .update({ checkout_url: res.url })
    .eq("id", reservationId);
  if (error) return { ok: false, error: error.message };

  revalidatePath(`/reservations/${reservationId}`);
  return { ok: true, url: res.url };
}
