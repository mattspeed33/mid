import type { Entity, PropertyStatus } from "@/lib/types";

export type EntityPrefMap = Record<Entity, { label: string; color: string }>;

const FALLBACK: EntityPrefMap = {
  "Auto Nova": { label: "Auto Nova", color: "var(--color-entity-a)" },
  "Novus Holdings": { label: "Novus Holdings", color: "var(--color-entity-b)" },
};

// Entity is the only place a brand-ish color shows up in lists: a small dot +
// label, customizable per LLC via Settings (prefs override the fallback).
export function EntityBadge({
  entity,
  prefs = FALLBACK,
}: {
  entity: Entity | null;
  prefs?: EntityPrefMap;
}) {
  if (!entity) return <span className="text-faint">—</span>;
  const { label, color } = prefs[entity] ?? FALLBACK[entity];
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  );
}

const STATUS_COLOR: Record<PropertyStatus, string> = {
  Active: "var(--color-income)",
  Inactive: "var(--color-faint)",
  Renovation: "oklch(0.6 0.13 70)", // amber
};

export function StatusBadge({ status }: { status: PropertyStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: STATUS_COLOR[status] }}
      />
      {status}
    </span>
  );
}
