import { notFound } from "next/navigation";
import { getProperty } from "@/actions/properties";
import { listFeeds } from "@/actions/feeds";
import { listReservations } from "@/actions/reservations";
import { listTransactions } from "@/actions/transactions";
import { PropertyDetail } from "@/components/property-detail";
import { FeedManager } from "@/components/feed-manager";
import { ReservationTable } from "@/components/reservation-table";
import { formatMoney, formatMonth } from "@/lib/format";
import { occupancyStats, totals } from "@/lib/rollups";

export const dynamic = "force-dynamic";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default async function PropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const property = await getProperty(id);
  if (!property) notFound();

  const [feeds, reservations, transactions] = await Promise.all([
    listFeeds(id),
    listReservations({ propertyId: id }),
    listTransactions({ propertyId: id }),
  ]);

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const monthFrom = `${y}-${pad(m + 1)}-01`;
  const monthTo = `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;
  const occ = occupancyStats([...reservations], [property], monthFrom, monthTo, id);
  const pnl = totals(transactions);

  return (
    <>
      <PropertyDetail property={property} />

      <div className="mx-auto max-w-3xl px-8 pb-12">
        {/* Metrics */}
        <section className="mt-2">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
            {formatMonth(`${y}-${pad(m + 1)}`)} · metrics
          </h2>
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 rounded-lg border border-line p-4 text-[14px]">
            <Stat label="Occupancy" value={`${Math.round(occ.occupancy * 100)}%`} />
            <Stat label="ADR" value={formatMoney(occ.adr)} />
            <Stat label="Booking rev" value={formatMoney(occ.revenue)} />
            <Stat label="Net (all-time)" value={formatMoney(pnl.net)} />
          </div>
        </section>

        {/* iCal feeds */}
        <section className="mt-9">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
            iCal feeds
          </h2>
          <FeedManager propertyId={id} feeds={feeds} />
        </section>

        {/* Reservations for this unit */}
        <section className="mt-9">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
            Reservations
          </h2>
          <ReservationTable reservations={reservations} properties={[property]} />
        </section>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-[12px] uppercase tracking-wider text-faint">
        {label}
      </span>
      <span className="tabular-nums text-[15px] text-ink">{value}</span>
    </span>
  );
}
