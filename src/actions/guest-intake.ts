"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { trustedOwner } from "@/lib/trusted-owner";
import { logEvent } from "@/actions/events";
import { startLeadConversation } from "@/actions/leads";
import { appendLeadMessage } from "@/actions/conversation";
import { appOrigin, leadForReservationId, loadOwnerSettings } from "@/lib/lead-context";
import { buildContext, renderTemplate } from "@/lib/email-vars";
import { uploadGuestDoc } from "@/lib/storage";
import {
  docError,
  docExtension,
  dobIsoError,
  formatUsPhone,
  phoneError,
  requiredText,
} from "@/lib/intake";
import type { GuestIntake, IntakeEditable, Property, Reservation } from "@/lib/types";

// The guest-details intake: five questions asked one at a time at a public
// /intake/<token> page, landing back on the reservation.
//
// Two halves, split by how they authorize. Everything above the divider runs
// with an operator session (currentOwner()); everything below it is reachable
// by anyone holding the token and must resolve owner_id *from the row* —
// currentOwner() throws without a session, and calling it there would 500 the
// guest's page.

/* ==================== Operator side (session-scoped) ==================== */

export interface IntakeLinkResult {
  ok: boolean;
  url?: string;
  intake?: GuestIntake;
  error?: string;
}

export async function getIntakeForReservation(
  reservationId: string,
  ownerId?: string,
): Promise<GuestIntake | null> {
  try {
    const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();
    const { data, error } = await supabase
      .from("guest_intakes")
      .select("*")
      .eq("owner_id", owner)
      .eq("reservation_id", reservationId)
      .maybeSingle();
    if (error) {
      // Fail-soft before the migration applies, like listAutomations.
      console.warn("getIntakeForReservation skipped:", error.message);
      return null;
    }
    return (data as GuestIntake) ?? null;
  } catch (err) {
    console.warn("getIntakeForReservation failed:", err);
    return null;
  }
}

// Mint (or return) the intake link for a reservation. The token is generated
// once and never rotated, so a link already sitting in the guest's inbox keeps
// working after a resend — and the unique index on reservation_id means a
// double-click can't create a second intake.
export async function generateIntakeLink(
  reservationId: string,
  ownerId?: string,
): Promise<IntakeLinkResult> {
  const owner = ownerId ? trustedOwner(ownerId) : await currentOwner();

  const { data: reservation } = await supabase
    .from("reservations")
    .select("id")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  if (!reservation) return { ok: false, error: "Reservation not found." };

  const existing = await getIntakeForReservation(reservationId, ownerId);
  if (existing) {
    return {
      ok: true,
      url: `${await appOrigin()}/intake/${existing.token}`,
      intake: existing,
    };
  }

  const token = crypto.randomUUID().replace(/-/g, "");
  const { data, error } = await supabase
    .from("guest_intakes")
    .insert({ owner_id: owner, reservation_id: reservationId, token, status: "sent" })
    .select("*")
    .single();
  if (error) return { ok: false, error: error.message };

  revalidatePath(`/reservations/${reservationId}`);
  return {
    ok: true,
    url: `${await appOrigin()}/intake/${token}`,
    intake: data as GuestIntake,
  };
}

// Operator corrections from the reservation rail — a typo'd employer name
// shouldn't need the guest to redo the form.
export async function updateIntakeField(
  reservationId: string,
  patch: Partial<IntakeEditable>,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("guest_intakes")
    .update(patch)
    .eq("owner_id", owner)
    .eq("reservation_id", reservationId);
  if (error) return { ok: false, error: error.message };

  for (const [field, value] of Object.entries(patch)) {
    await logEvent({
      recordType: "reservation",
      recordId: reservationId,
      verb: "updated",
      field,
      detail: value == null || value === "" ? "Cleared" : String(value),
    });
  }
  revalidatePath(`/reservations/${reservationId}`);
  return { ok: true };
}

// Email the guest their intake link. Mirrors sendLease: same thread, same send
// path, so the operator sees it where they see everything else the guest got.
export async function sendIntakeLink(
  reservationId: string,
): Promise<{ ok: boolean; error?: string }> {
  const owner = await currentOwner();
  const link = await generateIntakeLink(reservationId);
  if (!link.ok || !link.url) return { ok: false, error: link.error };

  const { data: resRow } = await supabase
    .from("reservations")
    .select("*")
    .eq("owner_id", owner)
    .eq("id", reservationId)
    .maybeSingle();
  const reservation = resRow as Reservation | null;
  if (!reservation) return { ok: false, error: "Reservation not found." };
  if (!reservation.guest_email)
    return { ok: false, error: "Add the guest's email to this reservation first." };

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

  const settings = await loadOwnerSettings(owner);
  const vars = buildContext({ reservation, property, settings, intakeUrl: link.url });
  const res = await startLeadConversation({
    guestEmail: reservation.guest_email,
    guestName: reservation.guest_name,
    reservationId,
    propertyId: reservation.property_id,
    source: reservation.platform,
    subject: renderTemplate("A few details for {property_name}", vars),
    body: renderTemplate(
      "Hi {guest_name},\n\nOne last thing before your stay — a few details we need on file. It takes about a minute:\n\n{intake_link}\n\nReply here with any questions.\n\n— {company_name}",
      vars,
    ),
  });
  if (!res.ok) return { ok: false, error: res.error };

  await logEvent({
    recordType: "reservation",
    recordId: reservationId,
    verb: "sent",
    detail: "Sent the guest-details form",
  });
  revalidatePath(`/reservations/${reservationId}`);
  return { ok: true };
}

/* ==================== Guest side (token-scoped, no session) ==================== */

function clientIp(h: Headers): string | null {
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return h.get("x-real-ip");
}

// Everything the public form needs and nothing more. Deliberately omits
// owner_id, the reservation id, and any access credentials.
export interface PublicIntake {
  companyName: string;
  guestName: string | null;
  propertyName: string | null;
  checkIn: string | null;
  checkOut: string | null;
  submitted: boolean;
  submittedAt: string | null;
  // Prefill: the phone the guest already gave us on their booking request.
  phoneHint: string | null;
  // Read-back for the already-submitted state. Filename only — never a URL.
  summary: {
    dateOfBirth: string | null;
    phone: string | null;
    employer: string | null;
    employerPhone: string | null;
    docName: string | null;
  } | null;
}

export async function getPublicIntake(token: string): Promise<PublicIntake | null> {
  const { data: row } = await supabase
    .from("guest_intakes")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (!row) return null;
  const intake = row as GuestIntake;
  const owner = intake.owner_id;

  const { data: resRow } = await supabase
    .from("reservations")
    .select("id, guest_name, property_id, check_in, check_out")
    .eq("owner_id", owner)
    .eq("id", intake.reservation_id)
    .maybeSingle();

  let propertyName: string | null = null;
  if (resRow?.property_id) {
    const { data: prop } = await supabase
      .from("properties")
      .select("name")
      .eq("owner_id", owner)
      .eq("id", resRow.property_id)
      .maybeSingle();
    propertyName = (prop?.name as string) ?? null;
  }

  // Prefer what the guest already told us over asking twice.
  let phoneHint = intake.phone;
  if (!phoneHint) {
    const { data: req } = await supabase
      .from("booking_requests")
      .select("guest_phone")
      .eq("owner_id", owner)
      .eq("reservation_id", intake.reservation_id)
      .not("guest_phone", "is", null)
      .limit(1)
      .maybeSingle();
    phoneHint = (req?.guest_phone as string) ?? null;
  }

  // Opening the link is a real signal for the operator. Stamped once — the
  // status guard on the update makes it idempotent, so a reload can't clobber
  // the original timestamp and a submitted intake never regresses to "opened".
  //
  // Deliberately no revalidatePath: this runs during the intake page's render,
  // where revalidatePath is not valid, and it would buy nothing anyway — the
  // reservation page is force-dynamic and re-reads on every visit.
  if (intake.status === "sent") {
    await supabase
      .from("guest_intakes")
      .update({ status: "opened", opened_at: new Date().toISOString() })
      .eq("id", intake.id)
      .eq("status", "sent");
  }

  const settings = await loadOwnerSettings(owner);
  const submitted = intake.status === "submitted";
  return {
    companyName: settings.company_name,
    guestName: (resRow?.guest_name as string) ?? null,
    propertyName,
    checkIn: (resRow?.check_in as string) ?? null,
    checkOut: (resRow?.check_out as string) ?? null,
    submitted,
    submittedAt: intake.submitted_at,
    phoneHint: phoneHint ? formatUsPhone(phoneHint) : null,
    summary: submitted
      ? {
          dateOfBirth: intake.date_of_birth,
          phone: intake.phone,
          employer: intake.employer,
          employerPhone: intake.employer_phone,
          docName: intake.id_doc_name,
        }
      : null,
  };
}

export type SubmitIntakeResult =
  | { ok: true; alreadySubmitted?: boolean }
  | { ok: false; error: string };

// The guest's submit. Re-validates everything the browser checked (the browser
// is not a trust boundary), stores the ID in the private bucket, and records
// the submission on the reservation.
export async function submitIntake(
  token: string,
  form: FormData,
): Promise<SubmitIntakeResult> {
  const { data: row } = await supabase
    .from("guest_intakes")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (!row) return { ok: false, error: "This link is no longer valid." };
  const intake = row as GuestIntake;
  const owner = intake.owner_id;

  // Idempotent: a double-submit (or a stale tab) reports the existing state
  // rather than overwriting a completed intake with a half-filled one.
  if (intake.status === "submitted") return { ok: true, alreadySubmitted: true };

  const dateOfBirth = String(form.get("date_of_birth") ?? "").trim();
  const phone = String(form.get("phone") ?? "").trim();
  const employer = String(form.get("employer") ?? "").trim();
  const employerPhone = String(form.get("employer_phone") ?? "").trim();
  const file = form.get("id_doc");

  const problem =
    dobIsoError(dateOfBirth) ??
    phoneError(phone) ??
    requiredText(employer, "Please enter an employer.") ??
    phoneError(employerPhone, "employer phone number");
  if (problem) return { ok: false, error: problem };

  if (!(file instanceof File)) return { ok: false, error: "Please attach a photo of your ID." };
  const fileProblem = docError({ type: file.type, size: file.size });
  if (fileProblem) return { ok: false, error: fileProblem };

  // Owner-prefixed path keeps one tenant's documents from ever colliding with
  // another's, and makes a bulk delete-by-prefix possible later.
  const path = `${owner}/${intake.id}/${crypto.randomUUID()}.${docExtension(file.type)}`;
  try {
    await uploadGuestDoc(path, new Uint8Array(await file.arrayBuffer()), file.type);
  } catch (e) {
    console.error("guest doc upload failed:", e);
    return { ok: false, error: "We couldn't upload that file. Please try again." };
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("guest_intakes")
    .update({
      status: "submitted",
      date_of_birth: dateOfBirth,
      phone: formatUsPhone(phone),
      employer,
      employer_phone: formatUsPhone(employerPhone),
      id_doc_path: path,
      id_doc_name: file.name,
      id_doc_type: file.type,
      id_doc_size: file.size,
      submitted_at: now,
      submitted_ip: clientIp(await headers()),
    })
    .eq("id", intake.id);
  if (error) return { ok: false, error: "We couldn't save that. Please try again." };

  // Best-effort bookkeeping — the guest is done either way, so nothing below
  // is allowed to turn a successful submission into an error.
  try {
    await logEvent({
      ownerId: owner,
      recordType: "reservation",
      recordId: intake.reservation_id,
      verb: "updated",
      detail: "Guest submitted their details",
      actor: "Guest",
    });
    const lead = await leadForReservationId(owner, intake.reservation_id);
    if (lead) {
      await appendLeadMessage(
        owner,
        lead.id,
        "out",
        `Guest completed the details form — date of birth, phone, employer and ID on file.`,
        { aiGenerated: false, posted: true, kind: "note" },
      );
    }
  } catch (e) {
    console.warn("intake bookkeeping failed:", e);
  }

  revalidatePath(`/reservations/${intake.reservation_id}`);
  return { ok: true };
}
