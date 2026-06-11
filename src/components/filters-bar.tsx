"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ENTITIES, type Property } from "@/lib/types";

// Shared soft control: white surface, stronger hairline, gentle lift — matches
// the card aesthetic instead of bare native inputs.
const CONTROL =
  "h-8 rounded-sm border border-line-strong bg-surface px-2.5 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";

// Shared filter bar for the dashboard and transactions list. Writes state to
// the URL query string so the server components re-fetch with the filters.
export function FiltersBar({
  properties,
  entityLabels,
  fiscalStartMonth = 1,
}: {
  properties: Property[];
  entityLabels?: Partial<Record<string, string>>;
  fiscalStartMonth?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("imported");
    router.push(`${pathname}?${next.toString()}`);
  }

  function setRange(from: string, to: string) {
    const next = new URLSearchParams(params.toString());
    next.set("from", from);
    next.set("to", to);
    next.delete("imported");
    router.push(`${pathname}?${next.toString()}`);
  }

  const hasFilters =
    params.get("from") ||
    params.get("to") ||
    params.get("propertyId") ||
    params.get("entity");

  const presets = buildPresets(fiscalStartMonth);
  const activePreset = presets.find(
    (p) => p.from === params.get("from") && p.to === params.get("to"),
  )?.label;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => {
          const active = p.label === activePreset;
          return (
            <button
              key={p.label}
              onClick={() => setRange(p.from, p.to)}
              className={`rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${
                active
                  ? "bg-accent-soft text-accent"
                  : "border border-line-strong bg-surface text-muted shadow-card hover:text-ink"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-3">
      <Field label="From">
        <input
          type="date"
          defaultValue={params.get("from") ?? ""}
          onChange={(e) => setParam("from", e.target.value)}
          className={`${CONTROL} tabular-nums`}
        />
      </Field>
      <Field label="To">
        <input
          type="date"
          defaultValue={params.get("to") ?? ""}
          onChange={(e) => setParam("to", e.target.value)}
          className={`${CONTROL} tabular-nums`}
        />
      </Field>
      <Field label="Property">
        <select
          value={params.get("propertyId") ?? ""}
          onChange={(e) => setParam("propertyId", e.target.value)}
          className={CONTROL}
        >
          <option value="">All</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Entity">
        <select
          value={params.get("entity") ?? ""}
          onChange={(e) => setParam("entity", e.target.value)}
          className={CONTROL}
        >
          <option value="">All</option>
          {ENTITIES.map((e) => (
            <option key={e} value={e}>
              {entityLabels?.[e] ?? e}
            </option>
          ))}
        </select>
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
    </div>
  );
}

// Quick date ranges, computed relative to today. The year preset follows the
// configured fiscal-year start (calendar year when it starts in January).
function buildPresets(
  fiscalStartMonth: number,
): { label: string; from: string; to: string }[] {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const minus = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    return d;
  };
  // Fiscal year containing today: starts in the year where month >= start.
  const startIdx = Math.min(11, Math.max(0, fiscalStartMonth - 1));
  const fyStartYear = m >= startIdx ? y : y - 1;
  return [
    {
      label: "This month",
      from: iso(new Date(y, m, 1)),
      to: iso(new Date(y, m + 1, 0)),
    },
    { label: "Last 7 days", from: iso(minus(6)), to: iso(now) },
    { label: "Last 30 days", from: iso(minus(29)), to: iso(now) },
    {
      label: startIdx === 0 ? "This year" : "Fiscal year",
      from: iso(new Date(fyStartYear, startIdx, 1)),
      to: iso(new Date(fyStartYear + 1, startIdx, 0)),
    },
  ];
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
