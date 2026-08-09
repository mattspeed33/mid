"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { getSettings } from "@/actions/settings";
import { startLeadConversation } from "@/actions/leads";
import { appendLeadMessage } from "@/actions/conversation";
import { leadForReservationId, loadOwnerSettings } from "@/lib/lead-context";
import { trustedOwner } from "@/lib/trusted-owner";
import { bodyToHtml, deliverEmail } from "@/lib/email";
import { buildContext, renderTemplate } from "@/lib/email-vars";
import { renderLeasePdf } from "@/lib/lease-pdf";
import { generateLeaseTemplateAI, tokenizeLeaseAI } from "@/lib/lease-ai";
import type { Lease, LeaseIntake, Property, Reservation } from "@/lib/types";

// Default lease body — a plain month-to-month furnished-rental agreement using
// the {token} variable engine. Owners edit this in Settings → Lease.
const DEFAULT_LEASE_BODY = `FURNISHED RESIDENTIAL LEASE AGREEMENT

This agreement is between {company_name} ("Host") and {guest_name} ("Guest")
for the furnished property at {property_address} ("Premises").

1. TERM. The tenancy runs from {check_in} to {check_out}.

2. RENT. Guest agrees to pay {monthly_rent} per month. The first payment of
{due_today} (first month plus one-time fees) is due to reserve the Premises;
thereafter {monthly_rent} per month until checkout. A final partial month, if
any, is prorated.

3. OCCUPANCY. The Premises are for residential use by the Guest and approved
occupants only. No subletting without written consent.

4. CARE OF PREMISES. Guest will keep the Premises clean and undamaged and
report any damage promptly. Guest is responsible for damage beyond normal
wear and tear.

5. HOUSE RULES. Guest agrees to the house rules: {house_rules}

6. UTILITIES. Included unless otherwise stated in writing.

7. CHECK-OUT. Guest will vacate by {check_out_time} on {check_out} and return
all keys/access devices.

By signing below, the Guest acknowledges they have read and agree to the terms
of this agreement.

— {company_name}`;

async function appOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "";
  const proto =
    host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
  return `${proto}://${host}`;
}

function clientIp(h: Headers): string | null {
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return h.get("x-real-ip");
}

// Sender config for an owner, read without a session (signLease is public).
async function senderSettingsFor(owner: string): Promise<{
  from_email: string | null;
  from_name: string | null;
  company_name: string;
  inbound_domain: string | null;
  reply_to: string | null;
}> {
  const { data } = await supabase
    .from("settings")
    .select("from_email, from_name, company_name, inbound_domain, reply_to")
    .eq("owner_id", owner)
    .maybeSingle();
  return {
    from_email: (data?.from_email as string) ?? null,
    from_name: (data?.from_name as string) ?? null,
    company_name: (data?.company_name as string) ?? "Modernova",
    inbound_domain: (data?.inbound_domain as string) ?? null,
    reply_to: (data?.reply_to as string) ?? null,
  };
}

/* ---------- template ---------- */

export async function getLeaseTemplate(ownerId?: string): Promise<{ body: string }> {
  try {
    const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
    const { data } = await supabase
      .from("lease_templates")
      .select("body")
      .eq("owner_id", owner)
      .maybeSingle();
    return { body: (data?.body as string) ?? DEFAULT_LEASE_BODY };
  } catch {
    return { body: DEFAULT_LEASE_BODY };
  }
}

export async function updateLeaseTemplate(body: string): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("lease_templates")
    .upsert({ owner_id: owner, body }, { onConflict: "owner_id" });
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
}

/* ---------- AI lease composer (Settings → Lease) ---------- */

// Persist the questionnaire answers on the owner's settings row. Best-effort: a
// missing lease_intake column (pre-migration) shouldn't fail the generate flow.
async function saveLeaseIntake(owner: string, intake: LeaseIntake): Promise<void> {
  const { error } = await supabase
    .from("settings")
    .upsert({ owner_id: owner, lease_intake: intake }, { onConflict: "owner_id" });
  if (error) console.warn("saveLeaseIntake skipped:", error.message);
}

// Questionnaire → AI-drafted, state-aware lease template. Saves the answers and
// returns the draft body for the operator to review before saving as the template
// (does NOT auto-save the template). Fail-soft when AI is unavailable.
export async function generateLeaseFromIntake(
  intake: LeaseIntake,
): Promise<{ ok: boolean; body?: string; error?: string }> {
  const owner = await currentOwner();
  const settings = await getSettings();
  await saveLeaseIntake(owner, intake);
  const result = await generateLeaseTemplateAI({
    intake,
    companyName: settings.company_name,
  });
  if (!result) {
    return { ok: false, error: "Couldn't generate a lease (AI unavailable)." };
  }
  return { ok: true, body: result.body };
}

// Upload/paste an existing lease → AI inserts the {tokens} in the right places.
// Returns the tokenized body for review. Accepts a PDF file and/or pasted text.
export async function tokenizeUploadedLease(
  form: FormData,
): Promise<{ ok: boolean; body?: string; error?: string }> {
  await currentOwner(); // gate to a signed-in operator
  const file = form.get("file");
  const pastedText = (form.get("pastedText") as string) ?? "";

  let pdfBase64: string | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.type !== "application/pdf") {
      return { ok: false, error: "Please upload a PDF (or paste the text)." };
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    pdfBase64 = bytes.toString("base64"); // no newlines — required by the API
  }

  if (!pdfBase64 && !pastedText.trim()) {
    return { ok: false, error: "Add a PDF or paste your lease text first." };
  }

  const result = await tokenizeLeaseAI({ pdfBase64, pastedText });
  if (!result) {
    return { ok: false, error: "Couldn't convert the lease (AI unavailable)." };
  }
  return { ok: true, body: result.body };
}

/* ---------- per-reservation lease ---------- */

async function loadReservationContext(owner: string, reservationId: string) {
  const { data: resRow } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  const reservation = (resRow as Reservation) ?? null;
  if (!reservation) return null;
  let property: Property | null = null;
  if (reservation.property_id) {
    const { data } = await supabase
      .from("properties")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", reservation.property_id)
      .maybeSingle();
    property = (data as Property) ?? null;
  }
  // loadOwnerSettings, not getSettings(): this function takes an owner and is
  // called from session-less paths, where getSettings() would fail-soft to
  // DEFAULT_SETTINGS and render a lease under the wrong company name.
  const settings = await loadOwnerSettings(owner);
  return { reservation, property, settings };
}

export async function getLeaseForReservation(
  reservationId: string,
): Promise<Lease | null> {
  try {
    const owner = await currentOwner();
    const { data } = await supabase
      .from("leases")
      .select("*")
      .eq("owner_id", owner)
      .eq("reservation_id", reservationId)
      .neq("status", "void")
      .order("created_at", { ascending: false })
      .limit(1);
    return (data?.[0] as Lease) ?? null;
  } catch {
    return null;
  }
}

export interface LeaseResult {
  ok: boolean;
  lease?: Lease;
  error?: string;
}

// Generate (or regenerate) the lease for a reservation: merge the template with
// the booking's data, snapshot it, and point reservation.lease_url at the public
// page. Regenerating voids any prior unsigned lease.
export async function generateLease(
  reservationId: string,
  ownerId?: string,
): Promise<LeaseResult> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
  const ctx = await loadReservationContext(owner, reservationId);
  if (!ctx) return { ok: false, error: "Reservation not found." };

  const { body: templateBody } = await getLeaseTemplate(ownerId);
  const merged = renderTemplate(
    templateBody,
    buildContext({
      reservation: ctx.reservation,
      property: ctx.property,
      settings: ctx.settings,
    }),
  );

  // Void prior non-signed leases for this reservation (keep signed ones as record).
  await supabase
    .from("leases")
    .update({ status: "void" })
    .eq("owner_id", owner)
    .eq("reservation_id", reservationId)
    .neq("status", "signed");

  const token = crypto.randomUUID().replace(/-/g, "");
  const { data, error } = await supabase
    .from("leases")
    .insert({
      owner_id: owner,
      reservation_id: reservationId,
      token,
      body: merged,
      status: "draft",
    })
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };

  const url = `${await appOrigin()}/lease/${token}`;
  await supabase
    .from("reservations")
    .update({ lease_url: url })
    .eq("owner_id", owner)
    .eq("id", reservationId);

  revalidatePath(`/reservations/${reservationId}`);
  return { ok: true, lease: data as Lease };
}

// Email the guest the lease link (reuses the email send path) and mark it sent.
export async function sendLease(reservationId: string): Promise<LeaseResult> {
  const owner = await currentOwner();
  const lease = await getLeaseForReservation(reservationId);
  if (!lease) return { ok: false, error: "Generate the lease first." };

  const ctx = await loadReservationContext(owner, reservationId);
  if (!ctx) return { ok: false, error: "Reservation not found." };
  const { reservation, property, settings } = ctx;
  if (!reservation.guest_email)
    return { ok: false, error: "Add the guest's email to this reservation first." };

  const vars = buildContext({ reservation, property, settings });
  const subject = renderTemplate("Your lease for {property_name}", vars);
  const body = renderTemplate(
    "Hi {guest_name},\n\nYour lease is ready to review and sign:\n\n{lease_link}\n\nReply here with any questions.\n\n— {company_name}",
    vars,
  );

  const res = await startLeadConversation({
    guestEmail: reservation.guest_email,
    guestName: reservation.guest_name,
    reservationId,
    propertyId: reservation.property_id,
    source: reservation.platform,
    subject,
    body,
  });
  if (!res.ok) return { ok: false, error: res.error };

  await supabase
    .from("leases")
    .update({ status: "sent" })
    .eq("owner_id", owner)
    .eq("id", lease.id)
    .neq("status", "signed");
  revalidatePath(`/reservations/${reservationId}`);
  return { ok: true };
}

/* ---------- public (token-scoped, session-less) ---------- */

export async function getPublicLease(token: string): Promise<{
  body: string;
  status: string;
  signer_name: string | null;
  signed_at: string | null;
} | null> {
  const { data } = await supabase
    .from("leases")
    .select("body, status, signer_name, signed_at")
    .eq("token", token)
    .maybeSingle();
  if (!data || data.status === "void") return null;
  return data as {
    body: string;
    status: string;
    signer_name: string | null;
    signed_at: string | null;
  };
}

// Record a signature. Public: the unguessable token is the authorization (like
// the inbound reply token). Idempotent — a second submit is a no-op.
export async function signLease(
  token: string,
  name: string,
): Promise<{ ok: boolean; error?: string }> {
  const signer = name.trim();
  if (!signer) return { ok: false, error: "Enter your full name to sign." };

  const { data: lease } = await supabase
    .from("leases")
    .select("id, status, reservation_id")
    .eq("token", token)
    .maybeSingle();
  if (!lease || lease.status === "void")
    return { ok: false, error: "This lease link is no longer valid." };
  if (lease.status === "signed") return { ok: true }; // already signed

  const ip = clientIp(await headers());
  const { error } = await supabase
    .from("leases")
    .update({
      status: "signed",
      signer_name: signer,
      signed_at: new Date().toISOString(),
      signed_ip: ip,
    })
    .eq("token", token)
    .neq("status", "signed");
  if (error) return { ok: false, error: error.message };

  // Best-effort: email the guest a printable copy of the signed lease.
  try {
    const [{ data: resv }, { data: full }] = await Promise.all([
      supabase
        .from("reservations")
        .select("guest_email")
        .eq("id", lease.reservation_id)
        .maybeSingle(),
      supabase
        .from("leases")
        .select("body, owner_id")
        .eq("token", token)
        .maybeSingle(),
    ]);
    const guestEmail = resv?.guest_email as string | undefined;
    if (guestEmail && full) {
      const origin = await appOrigin();
      const signedDate = new Date().toISOString().slice(0, 10);
      const text = `Your lease is signed — a PDF copy is attached for your records.\n\nYou can also view or print it any time: ${origin}/lease/${token}\n\nSigned by ${signer} on ${signedDate}.`;
      const settings = await senderSettingsFor(full.owner_id as string);
      const pdf = await renderLeasePdf({
        body: full.body as string,
        signerName: signer,
        signedAt: signedDate,
      });
      const sent = await deliverEmail(full.owner_id as string, {
        to: guestEmail,
        subject: "Your signed lease",
        html: bodyToHtml(text, settings.company_name),
        settings,
        replyToToken: null,
        attachments: [
          {
            filename: "signed-lease.pdf",
            content: Buffer.from(pdf).toString("base64"),
            contentType: "application/pdf",
          },
        ],
      });

      // Into the thread as well. This one fires from the guest's own signing,
      // so the transcript is the only place the operator would ever see it.
      const owner = full.owner_id as string;
      const lead = await leadForReservationId(owner, lease.reservation_id as string);
      if (lead) {
        await appendLeadMessage(owner, lead.id, "out", text, {
          aiGenerated: false,
          posted: !sent.error,
          channel: "email",
        });
      }
    }
  } catch (e) {
    console.warn(
      "signed-lease email failed:",
      e instanceof Error ? e.message : String(e),
    );
  }

  revalidatePath(`/lease/${token}`);
  revalidatePath(`/reservations/${lease.reservation_id}`);
  return { ok: true };
}
