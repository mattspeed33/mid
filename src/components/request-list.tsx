"use client";

import { useState } from "react";
import type { BookingRequestWithContext } from "@/actions/booking-requests";
import { BookingRequestCard } from "@/components/booking-request-card";
import { StatusIcon } from "@/components/status";

// The booking-request queue. Pending first (server-ordered), decided ones kept
// below as recent history — an operator wants to see what they just answered
// without leaving the page.
export function RequestList({ items }: { items: BookingRequestWithContext[] }) {
  const [showDecided, setShowDecided] = useState(false);

  const pending = items.filter((r) => r.status === "pending");
  const decided = items.filter((r) => r.status !== "pending");

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-16 text-center text-[13px] text-faint">
        No booking requests yet. They arrive when a guest submits dates from
        their portal link.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {pending.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {pending.map((r) => (
            <li key={r.id}>
              <BookingRequestCard request={r} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-2.5 rounded-[var(--radius)] border border-line bg-surface px-5 py-3.5">
          <StatusIcon tone="success" size={20} />
          <span className="text-[13.5px] text-muted">
            Nothing waiting — every request has an answer.
          </span>
        </div>
      )}

      {decided.length > 0 && (
        <div>
          <button
            onClick={() => setShowDecided((s) => !s)}
            className="text-[12.5px] font-semibold text-muted transition-colors hover:text-ink"
          >
            {showDecided ? "Hide" : "Show"} {decided.length} answered
          </button>
          {showDecided && (
            <ul className="mt-3 flex flex-col gap-3">
              {decided.map((r) => (
                <li key={r.id}>
                  <BookingRequestCard request={r} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
