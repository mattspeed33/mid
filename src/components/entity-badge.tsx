import type { Entity, PropertyStatus } from "@/lib/types";

// Entity is the only place a brand-ish color shows up in lists: a small dot +
// label, tinted per-LLC. No filled pills, no side stripes.
export function EntityBadge({ entity }: { entity: Entity | null }) {
  if (!entity) return <span className="text-faint">—</span>;
  const color =
    entity === "Auto Nova" ? "var(--color-entity-a)" : "var(--color-entity-b)";
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: color }}
      />
      {entity}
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
