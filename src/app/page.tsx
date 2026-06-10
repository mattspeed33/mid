import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { listReservations } from "@/actions/reservations";
import { listTransactions, type TxnFilters } from "@/actions/transactions";
import { FiltersBar } from "@/components/filters-bar";
import { formatDate, formatMoney, formatMonth } from "@/lib/format";
import {
  byCategory,
  byEntity,
  byMonth,
  byProperty,
  currentGuests,
  occupancyStats,
  totals,
  upcoming,
  vacantUnits,
} from "@/lib/rollups";
import type { Entity } from "@/lib/types";

export const dynamic = "force-dynamic";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const filters: TxnFilters = {
    from: sp.from || undefined,
    to: sp.to || undefined,
    propertyId: sp.propertyId || undefined,
    entity: (sp.entity as Entity) || undefined,
  };

  const [transactions, reservations, properties] = await Promise.all([
    listTransactions(filters),
    listReservations({ propertyId: filters.propertyId }),
    listProperties(),
  ]);
  const propName = new Map(properties.map((p) => [p.id, p.name]));

  // Metric band window: the user's date filter if set, else the current month.
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const bandFrom = filters.from ?? `${y}-${pad(m + 1)}-01`;
  const bandTo =
    filters.to ?? `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;
  const bandLabel =
    filters.from || filters.to
      ? "Selected range"
      : formatMonth(`${y}-${pad(m + 1)}`);
  const today = now.toISOString().slice(0, 10);

  const bandTxns = transactions.filter(
    (t) => t.date >= bandFrom && t.date <= bandTo,
  );
  const net = totals(bandTxns);
  const occ = occupancyStats(
    reservations,
    properties,
    bandFrom,
    bandTo,
    filters.propertyId,
  );
  const staying = currentGuests(reservations, today);
  const soon = upcoming(reservations, today, 7);
  const vacant = vacantUnits(properties, reservations, today);

  // Historical rollups (respect filters; all-time by default).
  const months = byMonth(transactions);
  const props = byProperty(transactions);
  const entities = byEntity(transactions);
  const cats = byCategory(transactions);

  const empty = transactions.length === 0 && reservations.length === 0;

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <h1 className="text-[22px] font-semibold tracking-tight text-ink">
        Dashboard
      </h1>

      <div className="mt-6">
        <FiltersBar properties={properties} />
      </div>

      {empty ? (
        <div className="mt-10 rounded-lg border border-dashed border-line py-16 text-center">
          <p className="text-[14px] text-muted">Nothing to show yet.</p>
          <p className="mt-1 text-[13px] text-faint">
            <Link href="/transactions/upload" className="text-accent">
              Upload a statement
            </Link>{" "}
            or{" "}
            <Link href="/reservations" className="text-accent">
              add a reservation
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          {/* Metric band — quiet type, no hero blocks. */}
          <div className="mt-7 border-y border-line py-4">
            <p className="mb-3 text-[12px] uppercase tracking-wider text-faint">
              {bandLabel}
            </p>
            <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
              <Metric
                label="Net income"
                value={formatMoney(net.net)}
                tone={net.net >= 0 ? "income" : "expense"}
                strong
              />
              <Metric
                label="Booking revenue"
                value={formatMoney(occ.revenue)}
                tone="income"
              />
              <Metric
                label="Occupancy"
                value={`${Math.round(occ.occupancy * 100)}%`}
              />
              <Metric label="ADR" value={formatMoney(occ.adr)} />
              <Metric label="RevPAR" value={formatMoney(occ.revpar)} />
              <span className="text-[12px] text-faint">
                {occ.bookedNights}/{occ.availableNights} nights booked
              </span>
            </div>
          </div>

          {/* Operations: staying now + alerts */}
          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Panel title="Staying now">
              {staying.length === 0 ? (
                <Empty>No active stays.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {staying.map((r) => (
                    <li key={r.id} className="flex items-center justify-between py-2">
                      <Link
                        href={`/reservations/${r.id}`}
                        className="text-[13px] text-ink hover:text-accent"
                      >
                        {propName.get(r.property_id) ?? "Unit"}
                        {r.guest_name ? ` · ${r.guest_name}` : ""}
                      </Link>
                      <span className="text-[12px] text-muted tabular-nums">
                        out {formatDate(r.check_out)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Next 7 days">
              {soon.length === 0 && vacant.length === 0 ? (
                <Empty>Nothing upcoming.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {soon.map((u, i) => (
                    <li
                      key={`${u.reservation.id}-${u.kind}-${i}`}
                      className="flex items-center justify-between py-2"
                    >
                      <Link
                        href={`/reservations/${u.reservation.id}`}
                        className="text-[13px] text-ink hover:text-accent"
                      >
                        <span
                          className={
                            u.kind === "check-in"
                              ? "text-income"
                              : "text-expense"
                          }
                        >
                          {u.kind === "check-in" ? "Check-in" : "Checkout"}
                        </span>{" "}
                        · {propName.get(u.reservation.property_id) ?? "Unit"}
                      </Link>
                      <span className="text-[12px] text-muted tabular-nums">
                        {formatDate(u.date)}
                      </span>
                    </li>
                  ))}
                  {vacant.length > 0 && (
                    <li className="py-2 text-[13px] text-muted">
                      Vacant now:{" "}
                      <span className="text-ink">
                        {vacant.map((p) => p.name).join(", ")}
                      </span>
                    </li>
                  )}
                </ul>
              )}
            </Panel>
          </div>

          {/* Financial rollups */}
          <RollupTable
            title="By month"
            cols={["Month", "Income", "Expenses", "Net"]}
            rows={months.map((mo) => [
              formatMonth(mo.month),
              formatMoney(mo.income),
              formatMoney(mo.expense),
              formatMoney(mo.net),
            ])}
          />
          <RollupTable
            title="By property"
            cols={["Property", "Income", "Expenses", "Net"]}
            rows={props.map((p) => [
              p.propertyId
                ? (propName.get(p.propertyId) ?? "Unknown")
                : "Unassigned",
              formatMoney(p.income),
              formatMoney(p.expense),
              formatMoney(p.net),
            ])}
          />
          <RollupTable
            title="By entity"
            cols={["Entity", "Income", "Expenses", "Net"]}
            rows={entities.map((e) => [
              e.entity ?? "Unassigned",
              formatMoney(e.income),
              formatMoney(e.expense),
              formatMoney(e.net),
            ])}
          />
          <RollupTable
            title="By category"
            cols={["Category", "Total"]}
            rows={cats.map((c) => [c.category, formatMoney(c.total)])}
          />
        </>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone?: "income" | "expense";
  strong?: boolean;
}) {
  const color =
    tone === "income"
      ? "text-income"
      : tone === "expense"
        ? "text-expense"
        : "text-ink";
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-[12px] uppercase tracking-wider text-faint">
        {label}
      </span>
      <span
        className={`tabular-nums ${strong ? "text-[18px] font-semibold" : "text-[15px]"} ${color}`}
      >
        {value}
      </span>
    </span>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-line p-4">
      <h2 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-3 text-[13px] text-faint">{children}</p>;
}

function RollupTable({
  title,
  cols,
  rows,
}: {
  title: string;
  cols: string[];
  rows: string[][];
}) {
  return (
    <section className="mt-9">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
        {title}
      </h2>
      <div className="overflow-hidden rounded-lg border border-line">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
              {cols.map((c, i) => (
                <th
                  key={c}
                  className={`px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr
                key={ri}
                className="border-b border-line/70 last:border-0 hover:bg-hover/60"
              >
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`px-3 py-2 ${ci > 0 ? "text-right tabular-nums text-ink" : "text-ink"}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
