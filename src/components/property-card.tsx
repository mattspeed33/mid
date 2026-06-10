import Link from "next/link";
import type { Property } from "@/lib/types";
import { EntityBadge, StatusBadge } from "./entity-badge";

export function PropertyCard({ property }: { property: Property }) {
  return (
    <Link
      href={`/properties/${property.id}`}
      className="group block rounded-lg border border-line bg-surface p-4 transition-colors duration-150 hover:bg-hover"
      style={{ transitionTimingFunction: "var(--ease-out-quint)" }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-medium text-ink">
            {property.name}
          </h3>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {property.address || "No address"}
          </p>
        </div>
        <span className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[11px] font-medium text-faint">
          {property.strategy}
        </span>
      </div>
      <div className="mt-4 flex items-center justify-between">
        <EntityBadge entity={property.entity} />
        <StatusBadge status={property.status} />
      </div>
    </Link>
  );
}
