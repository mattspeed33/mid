"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ENTITIES, type Property } from "@/lib/types";

// Shared filter bar for the dashboard and transactions list. Writes state to
// the URL query string so the server components re-fetch with the filters.
export function FiltersBar({ properties }: { properties: Property[] }) {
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

  const hasFilters =
    params.get("from") ||
    params.get("to") ||
    params.get("propertyId") ||
    params.get("entity");

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="From">
        <input
          type="date"
          defaultValue={params.get("from") ?? ""}
          onChange={(e) => setParam("from", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        />
      </Field>
      <Field label="To">
        <input
          type="date"
          defaultValue={params.get("to") ?? ""}
          onChange={(e) => setParam("to", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        />
      </Field>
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
      <Field label="Entity">
        <select
          value={params.get("entity") ?? ""}
          onChange={(e) => setParam("entity", e.target.value)}
          className="rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
        >
          <option value="">All</option>
          {ENTITIES.map((e) => (
            <option key={e} value={e}>
              {e}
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
