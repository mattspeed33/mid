"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createReservation } from "@/actions/reservations";
import type { Property } from "@/lib/types";

// "Add reservation" — pick a property, create a manual reservation, jump to its
// detail page for enrichment. Inline (no modal).
export function AddReservation({ properties }: { properties: Property[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? "");
  const [pending, startTransition] = useTransition();

  if (properties.length === 0) {
    return (
      <span className="text-[13px] text-faint">Add a property first</span>
    );
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
      >
        Add reservation
      </button>
    );
  }

  return (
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
            const r = await createReservation(propertyId);
            router.push(`/reservations/${r.id}`);
          })
        }
        className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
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
  );
}
