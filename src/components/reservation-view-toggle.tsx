"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Switches the Reservations page between the bookings list, the calendar, and
// the payments view. Writes the `view` URL param (empty/bookings = the list).
const VIEWS = [
  { value: "", label: "Bookings" },
  { value: "calendar", label: "Calendar" },
  { value: "payments", label: "Payments" },
] as const;

export function ReservationViewToggle() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const v = params.get("view");
  const current = v === "payments" || v === "calendar" ? v : "";

  function select(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("view", value);
    else next.delete("view");
    router.push(`${pathname}?${next.toString()}`);
  }

  return (
    <div className="inline-flex rounded-lg border border-line bg-app p-0.5">
      {VIEWS.map((v) => {
        const active = current === v.value;
        return (
          <button
            key={v.value}
            onClick={() => select(v.value)}
            aria-pressed={active}
            className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
              active
                ? "bg-surface text-ink shadow-card"
                : "text-muted hover:text-ink"
            }`}
          >
            {v.label}
          </button>
        );
      })}
    </div>
  );
}
