"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createReservation } from "@/actions/reservations";
import { ConflictNotice } from "@/components/conflict-notice";
import type { Property, ReservationConflict } from "@/lib/types";

function addDay(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
}

// "Add reservation" — a popup form to enter the new reservation's details
// (property, guest, dates) before creating. Double-booking is flagged only when
// the entered dates overlap an existing stay; otherwise the create succeeds and
// jumps to the detail page. Dates are entered by the user (never assumed today).
export function AddReservation({ properties }: { properties: Property[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState(""); // pick a property first
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [conflict, setConflict] = useState<ReservationConflict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function reset() {
    setPropertyId("");
    setGuestName("");
    setCheckIn("");
    setCheckOut("");
    setConflict(null);
    setError(null);
  }

  function close() {
    setOpen(false);
    reset();
  }

  if (properties.length === 0) {
    return <span className="text-[13px] text-faint">Add a property first</span>;
  }

  const datesValid =
    !!checkIn && !!checkOut && Date.parse(checkOut) > Date.parse(checkIn);
  const canCreate = !!propertyId && datesValid && !pending;

  function submit() {
    if (!canCreate) return;
    startTransition(async () => {
      setConflict(null);
      setError(null);
      try {
        const res = await createReservation({
          propertyId,
          checkIn,
          checkOut,
          guestName: guestName.trim() || null,
        });
        if (res.ok) router.push(`/reservations/${res.reservation.id}`);
        else setConflict(res.conflict);
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Couldn't create the reservation.",
        );
      }
    });
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn btn-primary">
        Add reservation
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add reservation"
            className="card w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-ink">
                New reservation
              </h2>
              <button
                onClick={close}
                aria-label="Close"
                className="text-faint transition-colors hover:text-ink"
              >
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden>
                  <path
                    d="M4 4l8 8M12 4l-8 8"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <Field label="Property">
                <select
                  value={propertyId}
                  onChange={(e) => {
                    setPropertyId(e.target.value);
                    setConflict(null);
                  }}
                  className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
                >
                  <option value="" disabled>
                    Select a property…
                  </option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>

              {/* The rest of the form appears once a property is chosen. */}
              {propertyId && (
                <>
                  <Field label="Guest name (optional)">
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="e.g. Jordan Rivera"
                      className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none placeholder:text-faint focus:border-accent"
                    />
                  </Field>

                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Check-in">
                      <input
                        type="date"
                        value={checkIn}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCheckIn(v);
                          setConflict(null);
                          if (
                            v &&
                            (!checkOut || Date.parse(checkOut) <= Date.parse(v))
                          )
                            setCheckOut(addDay(v));
                        }}
                        className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
                      />
                    </Field>
                    <Field label="Check-out">
                      <input
                        type="date"
                        value={checkOut}
                        min={checkIn ? addDay(checkIn) : undefined}
                        onChange={(e) => {
                          setCheckOut(e.target.value);
                          setConflict(null);
                        }}
                        className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
                      />
                    </Field>
                  </div>

                  {checkIn && checkOut && !datesValid && (
                    <p className="text-[12px] text-expense">
                      Check-out must be after check-in.
                    </p>
                  )}
                  {error && <p className="text-[12px] text-expense">{error}</p>}
                  <ConflictNotice
                    conflict={conflict}
                    onDismiss={() => setConflict(null)}
                  />
                </>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={close}
                className="px-3 py-1.5 text-[13px] text-muted transition-colors hover:text-ink"
              >
                Cancel
              </button>
              {propertyId && (
                <button
                  onClick={submit}
                  disabled={!canCreate}
                  className="btn btn-primary disabled:opacity-50"
                >
                  {pending ? "Creating…" : "Create reservation"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-muted">{label}</span>
      {children}
    </label>
  );
}
