"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Segmented control filtering the list by time relative to today. Writes the
// `when` URL param (empty = All); the server reads it in listReservations.
const TABS = [
  { value: "", label: "All" },
  { value: "past", label: "Past" },
  { value: "present", label: "Present" },
  { value: "future", label: "Future" },
] as const;

export function ReservationTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get("when") ?? "";

  function select(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("when", value);
    else next.delete("when");
    router.push(`${pathname}?${next.toString()}`);
  }

  return (
    <div className="inline-flex rounded-lg border border-line bg-app p-0.5">
      {TABS.map((t) => {
        const active = current === t.value;
        return (
          <button
            key={t.value}
            onClick={() => select(t.value)}
            aria-pressed={active}
            className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
              active
                ? "bg-surface text-ink shadow-card"
                : "text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
