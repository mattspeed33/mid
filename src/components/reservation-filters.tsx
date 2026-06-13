"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PLATFORMS, type Property } from "@/lib/types";

// Time-derived states (Active/Completed) are owned by the Past/Present/Future
// tabs; the Status filter only carries the states a user sets by hand.
const FILTERABLE_STATUSES = ["Inquiry", "Confirmed", "Cancelled"] as const;

// Filter bar for the reservations list. Writes to the URL query string.
export function ReservationFiltersBar({
  properties,
}: {
  properties: Property[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.push(`${pathname}?${next.toString()}`);
  }

  const hasFilters =
    params.get("propertyId") ||
    params.get("platform") ||
    params.get("status") ||
    params.get("from") ||
    params.get("to");

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Property">
        <select
          value={params.get("propertyId") ?? ""}
          onChange={(e) => setParam("propertyId", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        >
          <option value="">All</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Platform">
        <select
          value={params.get("platform") ?? ""}
          onChange={(e) => setParam("platform", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        >
          <option value="">All</option>
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Status">
        <select
          value={params.get("status") ?? ""}
          onChange={(e) => setParam("status", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        >
          <option value="">All</option>
          {FILTERABLE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </Field>
      <Field label="From">
        <input
          type="date"
          value={params.get("from") ?? ""}
          onChange={(e) => setParam("from", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        />
      </Field>
      <Field label="To">
        <input
          type="date"
          value={params.get("to") ?? ""}
          onChange={(e) => setParam("to", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        />
      </Field>
      {hasFilters && (
        <button
          onClick={() => router.push(pathname)}
          className="pb-1.5 text-[13px] text-muted transition-colors hover:text-ink"
        >
          Clear
        </button>
      )}
    </div>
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
      <span className="text-[11px] uppercase tracking-wider text-faint">
        {label}
      </span>
      {children}
    </label>
  );
}
