// Where a booking stands, as one ordered list of milestones.
//
// The facts are spread across four tables — booking_requests, leases, the
// reservation's own payment flags plus its linked transactions, and turnovers —
// and until now answering "what's left to do here?" meant opening four tabs and
// reconstructing it. This module is the single reading of those facts, kept pure
// (like payment-status.ts and reservation-phase.ts) so any surface can ask
// without a round trip and they all agree on the answer.
//
// Steps that cannot apply to a booking are omitted rather than shown gray: most
// reservations are manual or iCal-synced and never had a request, and a turnover
// row doesn't exist until the stay is near. A permanently-unreachable checkbox
// reads as outstanding work, which is exactly the confusion this is meant to end.

import { formatDate } from "@/lib/format";
import { reservationPhase } from "@/lib/reservation-phase";
import type { PaidToDate } from "@/lib/payment-status";
import type {
  BookingRequest,
  Lease,
  Reservation,
  Transaction,
  Turnover,
} from "@/lib/types";

export type LifecycleStepId =
  | "requested"
  | "approved"
  | "lease"
  | "payment"
  | "checkin"
  | "turnover";

export interface LifecycleStep {
  id: LifecycleStepId;
  label: string;
  done: boolean;
  /** YYYY-MM-DD to show on a completed step. Timestamps arrive normalized. */
  at: string | null;
  /** What clears this step, shown while it's pending. */
  hint: string | null;
  /** Tab to switch to on the reservation record. */
  tab?: string;
  /** For turnover, which lives on its own page rather than a tab. */
  href?: string;
  /** A failed payment is a problem, not merely pending. */
  tone?: "negative";
}

// timestamptz → YYYY-MM-DD. formatDate() parses date-only strings, and handing
// it a full timestamp makes it give up and echo the raw ISO back.
function day(ts: string | null | undefined): string | null {
  return ts ? ts.slice(0, 10) : null;
}

export function buildLifecycle({
  reservation,
  request,
  lease,
  pay,
  linkedPayouts,
  turnover,
  today = new Date().toISOString().slice(0, 10),
}: {
  reservation: Reservation;
  request: BookingRequest | null;
  lease: Lease | null;
  pay: PaidToDate;
  linkedPayouts: Transaction[];
  turnover: Turnover | null;
  today?: string;
}): LifecycleStep[] {
  const steps: LifecycleStep[] = [];

  // 1–2. Only for bookings that came through the portal.
  if (request) {
    steps.push({
      id: "requested",
      label: "Booking request",
      done: true,
      at: day(request.created_at),
      hint: null,
    });
    steps.push({
      id: "approved",
      label: "Approved",
      done: request.status === "approved",
      at: day(request.decided_at),
      hint: request.status === "pending" ? "Answer the request" : null,
      href: "/requests",
    });
  }

  // 3. Lease. The hint escalates with how far along it is, so a lease generated
  // but never sent reads as your move rather than the guest's.
  steps.push({
    id: "lease",
    label: "Lease signed",
    done: lease?.status === "signed",
    at: day(lease?.signed_at),
    hint:
      lease?.status === "signed"
        ? null
        : !lease
          ? "Generate the lease"
          : lease.status === "sent"
            ? "Waiting on the guest's signature"
            : "Send it to the guest",
    tab: "lease",
  });

  // 4. First payment received — not paid-in-full. A three-month stay isn't
  // unpaid in month one; whether the guest is *current* is a different question,
  // already answered by paidToDate in the Highlights strip above.
  const failed = reservation.payment_status === "failed";
  const paid = pay.paid > 0 || reservation.payment_status === "paid";
  steps.push({
    id: "payment",
    label: "Payment received",
    done: paid,
    // linkedPayouts comes back date-descending, so the earliest is last.
    at: linkedPayouts.length
      ? day(linkedPayouts[linkedPayouts.length - 1].date)
      : null,
    hint: paid
      ? null
      : failed
        ? "Payment failed — retry the charge"
        : reservation.checkout_url
          ? "Waiting on the first payment"
          : "Create the payment link",
    tab: "payments",
    ...(failed && !paid ? { tone: "negative" as const } : {}),
  });

  // 5. Nothing records an actual arrival, so this is the scheduled date passing
  // and is labelled as such. A waiting step — there's nothing to click.
  const arrived = reservationPhase(
    reservation.check_in,
    reservation.check_out,
    today,
  ) !== "Upcoming";
  steps.push({
    id: "checkin",
    label: "Checked in (scheduled)",
    done: arrived,
    at: arrived ? reservation.check_in : null,
    hint: arrived ? null : `Arrives ${formatDate(reservation.check_in)}`,
  });

  // 6. Turnovers are created lazily as the stay nears, so a missing row means
  // "not relevant yet", not "outstanding".
  if (turnover) {
    steps.push({
      id: "turnover",
      label: "Turnover scheduled",
      done: turnover.status !== "needed",
      at: day(turnover.scheduled_at),
      hint: turnover.status === "needed" ? "Schedule the cleaning" : null,
      href: "/turnovers",
    });
  }

  return steps;
}
