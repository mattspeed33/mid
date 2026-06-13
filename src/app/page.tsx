import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { listFailedPayments, listReservations } from "@/actions/reservations";
import { listTransactions, type TxnFilters } from "@/actions/transactions";
import { getEntityPrefsMap, getSettings } from "@/actions/settings";
import { FiltersBar } from "@/components/filters-bar";
import { PageHeader } from "@/components/page-header";
import { Badge, StatusIcon, type BadgeTone, type StatusTone } from "@/components/status";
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

  const [
    transactions,
    reservations,
    properties,
    entityPrefs,
    settings,
    failedPayments,
  ] = await Promise.all([
    listTransactions(filters),
    listReservations({ propertyId: filters.propertyId }),
    listProperties(),
    getEntityPrefsMap(),
    getSettings(),
    listFailedPayments(),
  ]);
  const propName = new Map(properties.map((p) => [p.id, p.name]));
  const entityLabels = Object.fromEntries(
    Object.entries(entityPrefs).map(([k, v]) => [k, v.label]),
  );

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

  // Recent activity — current stays, upcoming turnovers, and vacant units, as
  // one scannable feed of status cards.
  type Activity = {
    key: string;
    href: string;
    tone: StatusTone;
    title: string;
    subtitle: string;
    badge?: string;
    badgeTone?: BadgeTone;
  };
  const activity: Activity[] = [
    ...staying.map((r) => ({
      key: `s-${r.id}`,
      href: `/reservations/${r.id}`,
      tone: "success" as StatusTone,
      title: propName.get(r.property_id) ?? "Unit",
      subtitle: `${r.guest_name ? `${r.guest_name} · ` : ""}Staying now`,
      badge: `out ${formatDate(r.check_out)}`,
      badgeTone: "neutral" as BadgeTone,
    })),
    ...soon.map((u, i) => ({
      key: `u-${u.reservation.id}-${u.kind}-${i}`,
      href: `/reservations/${u.reservation.id}`,
      tone: (u.kind === "check-in" ? "success" : "pending") as StatusTone,
      title: propName.get(u.reservation.property_id) ?? "Unit",
      subtitle: u.kind === "check-in" ? "Upcoming check-in" : "Upcoming checkout",
      badge: formatDate(u.date),
      badgeTone: (u.kind === "check-in" ? "success" : "warm") as BadgeTone,
    })),
    ...vacant.map((p) => ({
      key: `v-${p.id}`,
      href: `/properties/${p.id}`,
      tone: "negative" as StatusTone,
      title: p.name,
      subtitle: "Vacant now",
    })),
  ];

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <PageHeader
        title="Dashboard"
        action={
          <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
            <span className="h-2 w-2 rounded-full bg-income" />
            {staying.length > 0
              ? `${staying.length} staying now`
              : "All quiet"}
          </span>
        }
      />

      <div className="mt-5">
        <FiltersBar
          properties={properties}
          entityLabels={entityLabels}
          fiscalStartMonth={settings.fiscal_year_start_month}
        />
      </div>

      {failedPayments.length > 0 && (
        <section className="card mt-6 border-expense/30 bg-expense/10 p-4">
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-expense" fill="none" aria-hidden>
              <path d="M8 1.5L15 14H1L8 1.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
              <path d="M8 6.5v3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              <circle cx="8" cy="11.5" r="0.6" fill="currentColor" />
            </svg>
            <h2 className="text-[13px] font-semibold text-expense-strong">
              {failedPayments.length} payment
              {failedPayments.length === 1 ? "" : "s"} failed
            </h2>
          </div>
          <ul className="mt-2 divide-y divide-expense/15">
            {failedPayments.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/reservations/${r.id}`}
                  className="flex items-center justify-between gap-3 py-1.5 text-[13px] text-ink transition-colors hover:text-accent"
                >
                  <span className="truncate">
                    {propName.get(r.property_id) ?? "Unit"}
                    {r.guest_name ? ` · ${r.guest_name}` : ""}
                  </span>
                  <span className="shrink-0 text-[12px] text-muted tabular-nums">
                    {formatDate(r.check_in)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {empty ? (
        <div className="card mt-8 border-dashed py-16 text-center">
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
          {/* Headline metrics */}
          <p className="mb-4 mt-8 text-[12px] text-faint">{bandLabel}</p>
          <div className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3">
            <BigMetric
              label="Net income"
              value={formatMoney(net.net)}
              tone={net.net > 0 ? "income" : net.net < 0 ? "expense" : undefined}
            />
            <BigMetric
              label="Booking revenue"
              value={formatMoney(occ.revenue)}
            />
            <BigMetric
              label="Occupancy"
              value={`${Math.round(occ.occupancy * 100)}%`}
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] text-muted">
            <span>
              ADR <span className="tabular-nums text-ink">{formatMoney(occ.adr)}</span>
            </span>
            <span>
              RevPAR{" "}
              <span className="tabular-nums text-ink">{formatMoney(occ.revpar)}</span>
            </span>
            <span className="tabular-nums text-faint">
              {occ.bookedNights}/{occ.availableNights} nights booked
            </span>
          </div>

          {/* Recent activity */}
          <h2 className="mb-3 mt-10 text-[15px] font-semibold text-ink">
            Recent activity
          </h2>
          {activity.length === 0 ? (
            <div className="card py-10 text-center text-[13px] text-muted">
              Nothing upcoming.
            </div>
          ) : (
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]">
              {activity.map((a) => (
                <Link
                  key={a.key}
                  href={a.href}
                  className="card flex items-center gap-3 p-3 transition-shadow duration-150 hover:shadow-pop"
                  style={{ transitionTimingFunction: "var(--ease-out-quint)" }}
                >
                  <StatusIcon tone={a.tone} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-ink">
                      {a.title}
                    </div>
                    <div className="truncate text-[12px] text-muted">
                      {a.subtitle}
                    </div>
                  </div>
                  {a.badge && <Badge tone={a.badgeTone}>{a.badge}</Badge>}
                </Link>
              ))}
            </div>
          )}

          {/* Financial rollups */}
          <div className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <RollupCard
              title="By month"
              cols={["Month", "Income", "Expenses", "Net"]}
              rows={months.map((mo) => [
                txt(formatMonth(mo.month)),
                money(mo.income),
                money(mo.expense),
                signed(mo.net),
              ])}
            />
            <RollupCard
              title="By property"
              cols={["Property", "Income", "Expenses", "Net"]}
              rows={props.map((p) => [
                txt(
                  p.propertyId
                    ? (propName.get(p.propertyId) ?? "Unknown")
                    : "Unassigned",
                ),
                money(p.income),
                money(p.expense),
                signed(p.net),
              ])}
            />
            <RollupCard
              title="By entity"
              cols={["Entity", "Income", "Expenses", "Net"]}
              rows={entities.map((e) => [
                txt(e.entity ? entityPrefs[e.entity].label : "Unassigned"),
                money(e.income),
                money(e.expense),
                signed(e.net),
              ])}
            />
            <RollupCard
              title="By category"
              cols={["Category", "Total"]}
              rows={cats.map((c) => [txt(c.category), signed(c.total)])}
            />
          </div>
        </>
      )}
    </div>
  );
}

function BigMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "income" | "expense" | "warm";
}) {
  const color =
    tone === "income"
      ? "text-income"
      : tone === "expense"
        ? "text-expense"
        : tone === "warm"
          ? "text-warm"
          : "text-ink";
  return (
    <div className="min-w-0">
      <div
        className={`tabular-nums text-[32px] font-semibold leading-none tracking-tight ${color}`}
      >
        {value}
      </div>
      <div className="mt-2 text-[13px] text-muted">{label}</div>
    </div>
  );
}

// Rollup cells carry an optional semantic tone so money columns read the same
// green/red as the transactions ledger (color with meaning, ink otherwise).
type Cell = { text: string; tone?: "income" | "expense" };
const txt = (text: string): Cell => ({ text });
const money = (n: number): Cell => ({ text: formatMoney(n) });
const signed = (n: number): Cell => ({
  text: formatMoney(n),
  tone: n > 0 ? "income" : n < 0 ? "expense" : undefined,
});

function RollupCard({
  title,
  cols,
  rows,
}: {
  title: string;
  cols: string[];
  rows: Cell[][];
}) {
  return (
    <section className="card overflow-hidden">
      <h2 className="px-4 pb-2 pt-3 text-[13px] font-semibold text-ink">
        {title}
      </h2>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-y border-line text-left text-[11px] uppercase tracking-wider text-faint">
            {cols.map((c, i) => (
              <th
                key={c}
                className={`px-4 py-2 font-medium ${i > 0 ? "text-right" : ""}`}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={cols.length}
                className="px-4 py-5 text-center text-[13px] text-faint"
              >
                No data yet.
              </td>
            </tr>
          ) : (
            rows.map((row, ri) => (
              <tr
                key={ri}
                className="border-b border-line/60 last:border-0 hover:bg-hover/60"
              >
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`px-4 py-2 ${ci > 0 ? "text-right tabular-nums" : ""} ${
                      cell.tone === "income"
                        ? "text-income"
                        : cell.tone === "expense"
                          ? "text-expense"
                          : "text-ink"
                    }`}
                  >
                    {cell.text}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}
