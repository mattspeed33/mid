"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createReservation } from "@/actions/reservations";
import { ConflictNotice } from "@/components/conflict-notice";
import type { Property, ReservationConflict } from "@/lib/types";

// "Add reservation" — pick a property, create a manual reservation, jump to its
// detail page for enrichment. Inline (no modal).
export function AddReservation({ properties }: { properties: Property[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? "");
  const [conflict, setConflict] = useState<ReservationConflict | null>(null);
  const [pending, startTransition] = useTransition();

  if (properties.length === 0) {
    return (
      <span className="text-[13px] text-faint">Add a property first</span>
    );
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="btn btn-primary">
        Add reservation
      </button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-2">
        <select
          value={propertyId}
          onChange={(e) => setPropertyId(e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
        >
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          disabled={pending || !propertyId}
          onClick={() =>
            startTransition(async () => {
              setConflict(null);
              const res = await createReservation(propertyId);
              if (res.ok) router.push(`/reservations/${res.reservation.id}`);
              else setConflict(res.conflict);
            })
          }
          className="btn btn-primary"
        >
          {pending ? "Creating…" : "Create"}
        </button>
        <button
          onClick={() => setOpen(false)}
          className="px-2 py-1.5 text-[13px] text-muted transition-colors hover:text-ink"
        >
          Cancel
        </button>
      </div>
      <div className="w-full max-w-sm">
        <ConflictNotice conflict={conflict} onDismiss={() => setConflict(null)} />
      </div>
    </div>
  );
}
