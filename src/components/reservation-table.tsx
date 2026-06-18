import Link from "next/link";
import type { Property, Reservation } from "@/lib/types";
import { formatDate, formatMoney } from "@/lib/format";
import { PlatformBadge, ReservationStatusBadge } from "./platform-badge";

function nights(checkIn: string, checkOut: string): number {
  return Math.max(
    0,
    Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000),
  );
}

export function ReservationTable({
  reservations,
  properties,
}: {
  reservations: Reservation[];
  properties: Property[];
}) {
  const name = new Map(properties.map((p) => [p.id, p.name]));
  const today = new Date().toISOString().slice(0, 10);

  if (reservations.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-16 text-center">
        <p className="text-[14px] text-muted">No reservations match.</p>
        <p className="mt-1 text-[13px] text-faint">
          Add one manually, or sync an iCal feed from a property.
        </p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="px-3 py-2 font-medium">Property</th>
            <th className="px-3 py-2 font-medium">Guest</th>
            <th className="px-3 py-2 font-medium">Platform</th>
            <th className="px-3 py-2 font-medium">Stay</th>
            <th className="px-3 py-2 text-right font-medium">Nights</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Rent</th>
          </tr>
        </thead>
        <tbody>
          {reservations.map((r) => (
            <tr
              key={r.id}
              className="group relative cursor-pointer border-b border-line/70 last:border-0 transition-colors hover:bg-hover/60"
            >
              <td className="px-3 py-2">
                {/* Stretched link: the whole row navigates, but this stays a real
                    anchor (keyboard-focusable, ⌘-click / open-in-new-tab work). */}
                <Link
                  href={`/reservations/${r.id}`}
                  className="text-ink after:absolute after:inset-0 group-hover:text-accent"
                >
                  {name.get(r.property_id) ?? "Unknown"}
                </Link>
              </td>
              <td className="px-3 py-2 text-ink">
                {r.guest_name || <span className="text-faint">—</span>}
              </td>
              <td className="px-3 py-2">
                <PlatformBadge platform={r.platform} />
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-muted tabular-nums">
                {formatDate(r.check_in)} → {formatDate(r.check_out)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-muted">
                {nights(r.check_in, r.check_out)}
              </td>
              <td className="px-3 py-2">
                <ReservationStatusBadge
                  checkIn={r.check_in}
                  checkOut={r.check_out}
                  today={today}
                />
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-ink">
                {formatMoney(r.total_rent)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
