"use client";

import { CATEGORIES, type Category } from "@/lib/types";

export function CategorySelect({
  value,
  onChange,
}: {
  value: Category;
  onChange: (v: Category) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as Category)}
      className="w-full rounded border border-line bg-app px-2 py-1 text-[13px] text-ink transition-colors hover:border-faint focus:border-accent"
    >
      {CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

export function PropertySelect({
  value,
  properties,
  onChange,
}: {
  value: string | null;
  properties: { id: string; name: string }[];
  onChange: (v: string | null) => void;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className="w-full rounded border border-line bg-app px-2 py-1 text-[13px] text-ink transition-colors hover:border-faint focus:border-accent"
    >
      <option value="">Unassigned</option>
      {properties.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}
