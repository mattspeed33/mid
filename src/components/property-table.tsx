import Link from "next/link";
import type { Property } from "@/lib/types";
import { formatMoney } from "@/lib/format";
import { EntityBadge, StatusBadge, type EntityPrefMap } from "./entity-badge";

// Properties as a record table (Attio paradigm), not a card grid.
export function PropertyTable({
  properties,
  entityPrefs,
}: {
  properties: Property[];
  entityPrefs?: EntityPrefMap;
}) {
  if (properties.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-16 text-center">
        <p className="text-[14px] text-muted">No properties yet.</p>
        <p className="mt-1 text-[13px] text-faint">
          Add your first unit to start tracking it.
        </p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">Address</th>
            <th className="px-3 py-2 font-medium">Entity</th>
            <th className="px-3 py-2 font-medium">Strategy</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Rent</th>
          </tr>
        </thead>
        <tbody>
          {properties.map((p) => (
            <tr
              key={p.id}
              className="group relative cursor-pointer border-b border-line/70 last:border-0 transition-colors hover:bg-hover/60"
            >
              <td className="px-3 py-2">
                {/* Stretched link: the whole row navigates, but this stays a real
                    anchor (keyboard-focusable, ⌘-click / open-in-new-tab work). */}
                <Link
                  href={`/properties/${p.id}`}
                  className="font-medium text-ink after:absolute after:inset-0 group-hover:text-accent"
                >
                  {p.name}
                </Link>
              </td>
              <td className="max-w-[260px] truncate px-3 py-2 text-muted">
                {p.address || "—"}
              </td>
              <td className="px-3 py-2">
                <EntityBadge entity={p.entity} prefs={entityPrefs} />
              </td>
              <td className="px-3 py-2 text-muted">{p.strategy}</td>
              <td className="px-3 py-2">
                <StatusBadge status={p.status} />
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-ink">
                {formatMoney(p.monthly_rent)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
