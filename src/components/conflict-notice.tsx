"use client";

import { formatDate } from "@/lib/format";
import type { ReservationConflict } from "@/lib/types";

// Inline, non-modal warning shown when a manual create/edit would double-book a
// property. Names the clashing stay and points at the next free date so the user
// can pick valid dates without leaving for the calendar. Renders nothing until a
// conflict is set. On-brand with the app's "no modals" rule.
export function ConflictNotice({
  conflict,
  onDismiss,
}: {
  conflict: ReservationConflict | null;
  onDismiss: () => void;
}) {
  if (!conflict) return null;

  const guest = conflict.guest_name ? ` (${conflict.guest_name})` : "";

  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-line bg-expense/10 px-2.5 py-2 text-[12px] leading-relaxed text-ink"
    >
      <svg
        viewBox="0 0 16 16"
        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-expense"
        fill="none"
        aria-hidden
      >
        <path
          d="M8 1.5L15 14H1L8 1.5z"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <path
          d="M8 6.5v3"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        <circle cx="8" cy="11.5" r="0.6" fill="currentColor" />
      </svg>
      <span className="min-w-0 flex-1">
        Already booked {formatDate(conflict.check_in)}–
        {formatDate(conflict.check_out)}
        {guest}.{" "}
        <span className="text-muted">
          Next free: {formatDate(conflict.next_free)} onward.
        </span>
      </span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="-mr-0.5 shrink-0 text-faint transition-colors hover:text-ink"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
          <path
            d="M4 4l8 8M12 4l-8 8"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}
