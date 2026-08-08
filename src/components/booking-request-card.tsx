"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  approveBookingRequest,
  declineBookingRequest,
  updateBookingRequest,
  type BookingRequestWithContext,
} from "@/actions/booking-requests";
import type { BookingRequestStatus, ReservationConflict } from "@/lib/types";
import { DateField, FieldRow, NumberField } from "@/components/record-view";
import { ConflictNotice } from "@/components/conflict-notice";
import { Badge, type BadgeTone } from "@/components/status";
import { formatDate, formatMoney, formatRelative } from "@/lib/format";

export const BOOKING_REQUEST_STATUS_META: Record<
  BookingRequestStatus,
  { label: string; tone: BadgeTone }
> = {
  pending: { label: "Needs your answer", tone: "warm" },
  approved: { label: "Approved", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

// A request left waiting this long gets called out — no auto-decline, just a
// nudge so nothing quietly rots in the queue.
const STALE_DAYS = 3;

function ageDays(iso: string): number {
  return Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
}

// The full submitted form, editable while pending, with the approve/decline
// decision attached. Shared by the /requests queue and the lead detail page so
// there is exactly one place a request is worked.
export function BookingRequestCard({
  request,
  showPropertyLink = true,
  onChanged,
}: {
  request: BookingRequestWithContext;
  showPropertyLink?: boolean;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [r, setR] = useState(request);
  const [conflict, setConflict] = useState<ReservationConflict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  // Approval succeeded but one of its automated follow-ups didn't. Holding this
  // on the card is the whole point — see approve().
  const [autoErrors, setAutoErrors] = useState<{
    reservationId: string;
    errors: string[];
  } | null>(null);

  const meta = BOOKING_REQUEST_STATUS_META[r.status];
  const isPending = r.status === "pending";
  const stale = isPending && ageDays(r.created_at) >= STALE_DAYS;
  // The guest was quoted a number. If editing the dates or pet flag has moved
  // the real total, say so rather than rebilling them silently on approval.
  const drift =
    r.quoted_total != null &&
    r.current_total != null &&
    Math.abs(r.current_total - r.quoted_total) >= 0.01;

  function patch(partial: Parameters<typeof updateBookingRequest>[1]) {
    const prev = r;
    setR((cur) => ({ ...cur, ...partial }));
    start(async () => {
      setError(null);
      setConflict(null);
      const res = await updateBookingRequest(r.id, partial);
      if (!res.ok) {
        setR(prev); // roll back the optimistic edit
        if (res.conflict) setConflict(res.conflict);
        else setError(res.error ?? "Couldn't save that change.");
        return;
      }
      router.refresh();
      onChanged?.();
    });
  }

  function approve() {
    start(async () => {
      setError(null);
      setConflict(null);
      setAutoErrors(null);
      const res = await approveBookingRequest(r.id);
      if (!res.ok) {
        if (res.conflict) setConflict(res.conflict);
        else setError(res.error ?? "Couldn't approve this request.");
        return;
      }
      // The booking is made either way. But if an automated follow-up failed —
      // no payment link, no lease — navigating away would scroll that past the
      // one person who can fix it. Stay put and say so.
      if (res.automationErrors?.length) {
        setAutoErrors({
          reservationId: res.reservationId,
          errors: res.automationErrors,
        });
        router.refresh();
        onChanged?.();
        return;
      }
      router.push(`/reservations/${res.reservationId}`);
    });
  }

  function decline() {
    start(async () => {
      setError(null);
      const res = await declineBookingRequest(r.id, reason);
      if (!res.ok) {
        setError(res.error ?? "Couldn't decline this request.");
        return;
      }
      setDeclining(false);
      setReason("");
      router.refresh();
      onChanged?.();
    });
  }

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-ink">
              {r.guest_name ?? "Guest"}
            </span>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {stale && <Badge tone="expense">Waiting {ageDays(r.created_at)}d</Badge>}
          </div>
          <p className="mt-0.5 text-[12px] text-faint">
            {showPropertyLink ? (
              <Link
                href={`/properties/${r.property_id}`}
                className="text-muted hover:text-accent"
              >
                {r.property_name}
              </Link>
            ) : (
              <span className="text-muted">{r.property_name}</span>
            )}
            {" · "}
            {formatDate(r.check_in)} → {formatDate(r.check_out)}
            {" · "}
            {r.nights} {r.nights === 1 ? "night" : "nights"}
            {" · asked "}
            {formatRelative(r.created_at)}
          </p>
        </div>

        {isPending && !declining && (
          <div className="flex shrink-0 gap-2">
            <button
              onClick={approve}
              disabled={pending}
              className="btn btn-accent disabled:opacity-50"
            >
              {pending ? "Approving…" : "Approve"}
            </button>
            <button
              onClick={() => setDeclining(true)}
              disabled={pending}
              className="btn btn-secondary disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        )}
      </div>

      {/* Decline is destructive-ish, so it arms into a confirm with an optional
          reason the guest actually sees on their portal. */}
      {declining && (
        <div className="mt-3 rounded-md border border-line bg-surface-2 p-3">
          <label className="block text-[12px] text-muted" htmlFor={`why-${r.id}`}>
            Why? (optional — the guest sees this)
          </label>
          <input
            id={`why-${r.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Those dates are already spoken for."
            className="field-touch mt-1.5 w-full rounded-md border border-line-strong bg-app px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
          <div className="mt-2.5 flex items-center gap-3">
            <button
              onClick={decline}
              disabled={pending}
              className="text-[12px] font-medium text-expense transition-opacity hover:opacity-80 disabled:opacity-50"
            >
              {pending ? "Declining…" : "Decline request"}
            </button>
            <button
              onClick={() => setDeclining(false)}
              disabled={pending}
              className="text-[12px] text-muted transition-colors hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Two columns, never four. A label+value row needs ~250px and this card
          sits in a max-width container about 630px wide whatever the viewport —
          so the old lg:grid-cols-4 gave each value ~35px and printed the dates
          over the next field's label. */}
      <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 border-t border-line pt-3 sm:grid-cols-2">
        <FieldRow icon="calendar" label="Check-in" dense>
          {isPending ? (
            <DateField
              value={r.check_in}
              busy={pending}
              onSave={(v) => v && patch({ check_in: v })}
            />
          ) : (
            <span className="text-[13px] tabular-nums text-ink">
              {formatDate(r.check_in)}
            </span>
          )}
        </FieldRow>
        <FieldRow icon="calendar" label="Check-out" dense>
          {isPending ? (
            <DateField
              value={r.check_out}
              busy={pending}
              onSave={(v) => v && patch({ check_out: v })}
            />
          ) : (
            <span className="text-[13px] tabular-nums text-ink">
              {formatDate(r.check_out)}
            </span>
          )}
        </FieldRow>
        <FieldRow icon="user" label="Guests" dense>
          {isPending ? (
            <NumberField
              value={r.guests}
              busy={pending}
              onSave={(v) => patch({ guests: v })}
            />
          ) : (
            <span className="text-[13px] text-ink">{r.guests ?? "—"}</span>
          )}
        </FieldRow>
        <FieldRow icon="tag" label="Pet" dense>
          {isPending ? (
            <button
              onClick={() => patch({ bringing_pet: !r.bringing_pet })}
              disabled={pending}
              className="text-[13px] text-ink transition-colors hover:text-accent disabled:opacity-50"
            >
              {r.bringing_pet ? "Yes — bringing a pet" : "No pet"}
            </button>
          ) : (
            <span className="text-[13px] text-ink">
              {r.bringing_pet ? "Yes" : "No"}
            </span>
          )}
        </FieldRow>
      </div>

      {(r.guest_email || r.guest_phone) && (
        <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
          {r.guest_email && (
            <FieldRow icon="mail" label="Email">
              <a
                href={`mailto:${r.guest_email}`}
                className="truncate text-[13px] text-ink hover:text-accent"
              >
                {r.guest_email}
              </a>
            </FieldRow>
          )}
          {r.guest_phone && (
            <FieldRow icon="phone" label="Phone">
              <span className="text-[13px] text-ink">{r.guest_phone}</span>
            </FieldRow>
          )}
        </div>
      )}

      {r.message && (
        <blockquote className="mt-3 border-l-2 border-line-strong pl-3 text-[13px] leading-relaxed text-muted">
          {r.message}
        </blockquote>
      )}

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-3">
        <span className="text-[12px] text-muted">
          {r.quoted_total != null ? "Quoted to guest" : "Total"}
        </span>
        <span className="text-[14px] font-semibold tabular-nums text-ink">
          {formatMoney(r.quoted_total ?? r.current_total)}
        </span>
      </div>
      {drift && (
        <p className="mt-1 text-[12px] text-expense">
          These dates now price at {formatMoney(r.current_total)} — approving
          charges the new total, not the quote.
        </p>
      )}

      {r.status === "declined" && r.decline_reason && (
        <p className="mt-2 text-[12px] text-muted">
          Declined: {r.decline_reason}
        </p>
      )}
      {r.status === "approved" && r.reservation_id && (
        <Link
          href={`/reservations/${r.reservation_id}`}
          className="mt-2 inline-block text-[12.5px] font-semibold text-accent"
        >
          View reservation →
        </Link>
      )}

      {autoErrors && (
        <div
          role="status"
          className="mt-3 rounded-md border border-line-strong bg-accent-soft p-3"
        >
          <p className="text-[13px] font-semibold text-ink">
            Booked — but {autoErrors.errors.length === 1 ? "one step" : "some steps"}{" "}
            didn&apos;t finish
          </p>
          <ul className="mt-1.5 space-y-1">
            {autoErrors.errors.map((e, i) => (
              <li key={i} className="text-[12.5px] leading-relaxed text-expense">
                {e}
              </li>
            ))}
          </ul>
          <Link
            href={`/reservations/${autoErrors.reservationId}`}
            className="mt-2 inline-block text-[12.5px] font-semibold text-accent"
          >
            Open the reservation to finish up →
          </Link>
        </div>
      )}

      <div className="mt-2 empty:mt-0">
        <ConflictNotice conflict={conflict} onDismiss={() => setConflict(null)} />
      </div>
      {error && <p className="mt-2 text-[13px] text-expense">{error}</p>}
    </div>
  );
}
