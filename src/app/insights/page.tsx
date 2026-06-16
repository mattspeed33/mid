import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { listFailedPayments, listReservations } from "@/actions/reservations";
import { listTransactions, type TxnFilters } from "@/actions/transactions";
import { getEntityPrefsMap, getSettings } from "@/actions/settings";
import { formatDate, formatMoney, formatMonth } from "@/lib/format";
import {
  byCategory,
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

// Split a money string into dollars + cents so the cents can render smaller/faint.
function splitMoney(n: number): { dollars: string; cents: string; neg: boolean } {
  const neg = n < 0;
  const s = formatMoney(Math.abs(n)); // "$1,259.19"
  const [d, c] = s.split(".");
  return { dollars: (neg ? "−" : "") + d, cents: c ? `.${c}` : "", neg };
}

export default async function InsightsPage({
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

  const [transactions, reservations, properties, entityPrefs] =
    await Promise.all([
      listTransactions(filters),
      listReservations({ propertyId: filters.propertyId }),
      listProperties(),
      getEntityPrefsMap(),
    ]);
  await getSettings();
  await listFailedPayments();
  const propName = new Map(properties.map((p) => [p.id, p.name]));

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const bandFrom = `${y}-${pad(m + 1)}-01`;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const bandTo = `${y}-${pad(m + 1)}-${pad(daysInMonth)}`;
  const today = now.toISOString().slice(0, 10);

  const bandTxns = transactions.filter((t) => t.date >= bandFrom && t.date <= bandTo);
  const net = totals(bandTxns);
  const occ = occupancyStats(reservations, properties, bandFrom, bandTo, filters.propertyId);
  const staying = currentGuests(reservations, today);
  const soon = upcoming(reservations, today, 7);
  const vacant = vacantUnits(properties, reservations, today);

  const months = byMonth(transactions); // chronological {month, income, expense, net}
  const props = byProperty(transactions);
  const cats = byCategory(transactions);

  const heroNet = splitMoney(net.net);

  // Occupancy heatmap for the current month (a day is booked if an occupying
  // reservation covers it).
  const occupying = reservations.filter((r) =>
    ["Confirmed", "Active", "Completed"].includes(r.status),
  );
  const bookedDay: boolean[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const day = `${y}-${pad(m + 1)}-${pad(d)}`;
    bookedDay[d] = occupying.some((r) => r.check_in <= day && day < r.check_out);
  }
  const bookedCount = bookedDay.filter(Boolean).length;

  // Net-by-month bars (last 6).
  const bars = months.slice(-6);
  const maxAbs = Math.max(1, ...bars.map((b) => Math.abs(b.net)));

  // Sparkline from the last ~7 months of net.
  const spark = months.slice(-7);
  const sparkVals = spark.map((s) => s.net);
  const sMin = Math.min(0, ...sparkVals);
  const sMax = Math.max(0, ...sparkVals);
  const sRange = sMax - sMin || 1;
  const sparkPts = sparkVals.map((v, i) => {
    const x = sparkVals.length > 1 ? (i / (sparkVals.length - 1)) * 300 : 300;
    const yy = 82 - ((v - sMin) / sRange) * 68;
    return [Math.round(x), Math.round(yy)] as [number, number];
  });
  const sparkLine = sparkPts.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ");
  const last = sparkPts[sparkPts.length - 1];

  return (
    <div className="terra-fade h-full overflow-y-auto">
      <div className="mx-auto max-w-[1140px] px-11 pb-16 pt-9">
        <div className="eyebrow flex items-center justify-between">
          <span>Nº 07 · Insights</span>
          <span>{formatMonth(`${y}-${pad(m + 1)}`)}</span>
        </div>

        {/* HERO */}
        <div className="mt-5 flex items-end justify-between gap-8 border-b border-line pb-7">
          <div>
            <div className="text-[14px] text-faint">Net income · this month</div>
            <div className="mt-1.5 font-serif text-[74px] font-medium leading-none tracking-[-0.03em]">
              {heroNet.dollars}
              <span className="text-[42px] text-[#B0A693]">{heroNet.cents}</span>
            </div>
            <div className="mt-3.5 flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[13px] font-semibold"
                style={
                  net.net >= 0
                    ? { background: "#E7ECE2", color: "#5C7355" }
                    : { background: "#F7E7DD", color: "#B5503B" }
                }
              >
                {net.net >= 0 ? "↑" : "↓"} {formatMoney(net.income)} in ·{" "}
                {formatMoney(net.expense)} out
              </span>
            </div>
          </div>
          {sparkPts.length > 1 && (
            <svg width="300" height="96" viewBox="0 0 300 96" className="shrink-0 overflow-visible">
              <defs>
                <linearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#C77E54" stopOpacity="0.22" />
                  <stop offset="1" stopColor="#C77E54" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={`${sparkLine} L300 96 L0 96 Z`} fill="url(#spark)" />
              <path d={sparkLine} fill="none" stroke="#B65A36" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {last && <circle cx={last[0]} cy={last[1]} r="4.5" fill="#B65A36" />}
              {last && <circle cx={last[0]} cy={last[1]} r="8" fill="none" stroke="#B65A36" strokeOpacity="0.3" strokeWidth="2" />}
            </svg>
          )}
        </div>

        {/* SECONDARY STATS */}
        <div className="mt-6 flex flex-wrap gap-10">
          <Stat label="Booking revenue" value={formatMoney(occ.revenue)} />
          <Stat label="Occupancy" value={`${Math.round(occ.occupancy * 100)}%`} sage />
          <Stat label="ADR" value={formatMoney(occ.adr)} />
          <Stat label="RevPAR" value={formatMoney(occ.revpar)} />
          <Stat
            label="Nights booked"
            value={
              <>
                {occ.bookedNights}
                <span className="text-[#B0A693]">/{occ.availableNights}</span>
              </>
            }
          />
        </div>

        {/* HEATMAP + BARS */}
        <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-6">
            <div className="flex items-center justify-between">
              <h4 className="font-serif text-[17px] font-semibold">
                Occupancy · {formatMonth(`${y}-${pad(m + 1)}`)}
              </h4>
              <div className="flex items-center gap-3 text-[11.5px] text-faint">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[9px] w-[9px] rounded-[3px]" style={{ background: "#7C8B6F" }} />
                  Booked
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-[9px] w-[9px] rounded-[3px]" style={{ border: "1.5px dotted #CFC0A6" }} />
                  Vacant
                </span>
              </div>
            </div>
            <div className="mt-[18px] grid grid-cols-10 gap-1.5">
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
                <div
                  key={d}
                  className="h-[22px] rounded-[5px]"
                  style={
                    bookedDay[d]
                      ? { background: "#7C8B6F", border: "1px solid #6E7D62" }
                      : { border: "1.5px dotted #CFC0A6" }
                  }
                />
              ))}
            </div>
            <div className="mt-4 text-[13px] text-faint">
              {occ.bookedNights} of {occ.availableNights} room-nights booked ·{" "}
              {bookedCount} booked day{bookedCount === 1 ? "" : "s"} this month
            </div>
          </div>

          <div className="card p-6">
            <h4 className="font-serif text-[17px] font-semibold">Net by month</h4>
            <div className="text-[13px] text-faint">Last six months</div>
            <div className="mt-[18px] flex h-[120px] items-end gap-3.5 pb-0.5">
              {bars.length === 0 ? (
                <div className="text-[13px] text-faint">No data yet.</div>
              ) : (
                bars.map((b) => {
                  const h = Math.max(6, Math.round((Math.abs(b.net) / maxAbs) * 92));
                  return (
                    <div key={b.month} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                      <div
                        style={{
                          width: "70%",
                          maxWidth: 34,
                          height: h,
                          borderRadius: "6px 6px 4px 4px",
                          background: b.net >= 0 ? "#7C8B6F" : "#D89B72",
                        }}
                      />
                      <div className="text-[11.5px] font-medium text-faint">
                        {formatMonth(b.month).split(" ")[0]}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* RECENT ACTIVITY */}
        <h3 className="mb-4 mt-10 font-serif text-[21px] font-semibold">Recent activity</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {staying.length + soon.length + vacant.length === 0 ? (
            <div className="card col-span-full py-10 text-center text-[13px] text-faint">
              Nothing upcoming.
            </div>
          ) : (
            <>
              {staying.map((r) => (
                <ActivityCard
                  key={`s-${r.id}`}
                  href={`/reservations/${r.id}`}
                  glyph="✓"
                  sage
                  title={propName.get(r.property_id) ?? "Unit"}
                  subtitle={`${r.guest_name ? `${r.guest_name} · ` : ""}Staying now`}
                  badge={`out ${formatDate(r.check_out)}`}
                />
              ))}
              {soon.map((u, i) => (
                <ActivityCard
                  key={`u-${u.reservation.id}-${i}`}
                  href={`/reservations/${u.reservation.id}`}
                  glyph={u.kind === "check-in" ? "→" : "←"}
                  title={propName.get(u.reservation.property_id) ?? "Unit"}
                  subtitle={u.kind === "check-in" ? "Upcoming check-in" : "Upcoming checkout"}
                  badge={formatDate(u.date)}
                />
              ))}
              {vacant.map((p) => (
                <ActivityCard
                  key={`v-${p.id}`}
                  href={`/properties/${p.id}`}
                  glyph="○"
                  title={p.name}
                  subtitle="Vacant now"
                />
              ))}
            </>
          )}
        </div>

        {/* TABLES */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-6">
            <h4 className="mb-3.5 font-serif text-[17px] font-semibold">By property</h4>
            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-[18px] gap-y-2.5 border-b border-[#F0E8D9] pb-2.5 text-[11px] font-semibold uppercase tracking-[0.03em] text-faint">
              <div>Property</div>
              <div className="text-right">Income</div>
              <div className="text-right">Expenses</div>
              <div className="text-right">Net</div>
            </div>
            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-[18px] gap-y-3 pt-3.5 text-[14px]">
              {props.map((p, i) => (
                <Row3
                  key={i}
                  label={p.propertyId ? (propName.get(p.propertyId) ?? "Unknown") : "Unassigned"}
                  income={p.income}
                  expense={p.expense}
                  netv={p.net}
                />
              ))}
            </div>
          </div>
          <div className="card p-6">
            <h4 className="mb-3.5 font-serif text-[17px] font-semibold">By category</h4>
            <div className="grid grid-cols-[1fr_auto] gap-x-[18px] gap-y-2.5 border-b border-[#F0E8D9] pb-2.5 text-[11px] font-semibold uppercase tracking-[0.03em] text-faint">
              <div>Category</div>
              <div className="text-right">Total</div>
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-x-[18px] gap-y-3 pt-3.5 text-[14px]">
              {cats.map((c, i) => (
                <div key={i} className="contents">
                  <div className="font-medium">{c.category}</div>
                  <div
                    className="text-right font-semibold tabular-nums"
                    style={{ color: c.total >= 0 ? "#5C7355" : "#B5503B" }}
                  >
                    {c.total < 0 ? "−" : ""}
                    {formatMoney(Math.abs(c.total))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sage,
}: {
  label: string;
  value: React.ReactNode;
  sage?: boolean;
}) {
  return (
    <div>
      <div
        className="font-serif text-[30px] font-medium tabular-nums"
        style={sage ? { color: "#7C8B6F" } : undefined}
      >
        {value}
      </div>
      <div className="mt-1.5 text-[13px] text-faint">{label}</div>
    </div>
  );
}

function Row3({
  label,
  income,
  expense,
  netv,
}: {
  label: string;
  income: number;
  expense: number;
  netv: number;
}) {
  return (
    <div className="contents">
      <div className="font-medium">{label}</div>
      <div className="text-right tabular-nums">{formatMoney(income)}</div>
      <div className="text-right tabular-nums">{formatMoney(Math.abs(expense))}</div>
      <div
        className="text-right font-semibold tabular-nums"
        style={{ color: netv >= 0 ? "#5C7355" : "#B5503B" }}
      >
        {netv < 0 ? "−" : ""}
        {formatMoney(Math.abs(netv))}
      </div>
    </div>
  );
}

function ActivityCard({
  href,
  glyph,
  title,
  subtitle,
  badge,
  sage,
}: {
  href: string;
  glyph: string;
  title: string;
  subtitle: string;
  badge?: string;
  sage?: boolean;
}) {
  return (
    <Link
      href={href}
      className="card flex items-center gap-3.5 p-[18px_20px] transition-all hover:-translate-y-[3px] hover:shadow-pop"
      style={{ transitionTimingFunction: "var(--ease-out-quint)" }}
    >
      <div
        className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] text-[18px]"
        style={
          sage
            ? { background: "#E7ECE2", color: "#5C7355" }
            : { background: "#F1EADC", color: "#B0A693" }
        }
      >
        {glyph}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold">{title}</div>
        <div className="mt-0.5 truncate text-[13px] text-faint">{subtitle}</div>
      </div>
      {badge && (
        <div className="shrink-0 whitespace-nowrap rounded-lg bg-surface-2 px-2.5 py-1 text-[12px] font-semibold text-muted">
          {badge}
        </div>
      )}
    </Link>
  );
}
