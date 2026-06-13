"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Property, Reservation, ReservationConflict } from "@/lib/types";
import { createReservation } from "@/actions/reservations";
import { ConflictNotice } from "@/components/conflict-notice";
import { platformColor } from "./platform-badge";

// Calendar across all units. Timeline (rows = properties, day columns, booking
// bars) by default; toggle to a traditional month grid. Only Confirmed/Active/
// Completed reservations are shown.
//
// The timeline uses Hospitable's half-day convention: each day is two sub-
// columns, a stay runs from the afternoon of check-in to the morning of
// check-out, so back-to-back bookings (turnovers) show a clean diagonal gap on
// the shared day instead of overlapping.
const SHOWN = new Set(["Confirmed", "Active", "Completed"]);

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function iso(y: number, m0: number, d: number) {
  return `${y}-${pad(m0 + 1)}-${pad(d)}`;
}
function addDaysIso(isoStr: string, n: number): string {
  const d = new Date(isoStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function CalendarView({
  reservations,
  properties,
}: {
  reservations: Reservation[];
  properties: Property[];
}) {
  const now = new Date();
  const router = useRouter();
  const [view, setView] = useState<"timeline" | "month">("timeline");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-based
  const [conflict, setConflict] = useState<ReservationConflict | null>(null);
  const [pending, startTransition] = useTransition();

  const shown = useMemo(
    () => reservations.filter((r) => SHOWN.has(r.status)),
    [reservations],
  );

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthStart = iso(year, month, 1);
  const monthEnd = iso(year, month, daysInMonth);
  const monthLabel = new Date(year, month, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const todayIso = new Date().toISOString().slice(0, 10);

  // Overall month occupancy across all shown units (booked nights / available).
  const occupancy = useMemo(() => {
    if (properties.length === 0) return 0;
    let covered = 0;
    for (const p of properties) {
      for (let d = 1; d <= daysInMonth; d++) {
        const day = iso(year, month, d);
        if (
          shown.some(
            (r) =>
              r.property_id === p.id &&
              r.check_in <= day &&
              day < r.check_out,
          )
        )
          covered += 1;
      }
    }
    return Math.round((covered / (properties.length * daysInMonth)) * 100);
  }, [properties, shown, daysInMonth, year, month]);

  function prev() {
    if (month === 0) {
      setYear(year - 1);
      setMonth(11);
    } else setMonth(month - 1);
  }
  function next() {
    if (month === 11) {
      setYear(year + 1);
      setMonth(0);
    } else setMonth(month + 1);
  }

  function createOn(propertyId: string, dateIso: string) {
    if (pending) return;
    const checkOut = new Date(Date.parse(`${dateIso}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    startTransition(async () => {
      try {
        setConflict(null);
        const res = await createReservation({
          propertyId,
          checkIn: dateIso,
          checkOut,
        });
        if (res.ok) router.push(`/reservations/${res.reservation.id}`);
        else setConflict(res.conflict);
      } catch (e) {
        console.error(e);
      }
    });
  }

  return (
    <div>
      {conflict && (
        <div className="mb-4">
          <ConflictNotice
            conflict={conflict}
            onDismiss={() => setConflict(null)}
          />
        </div>
      )}
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            onClick={prev}
            className="rounded-md border border-line px-2 py-1 text-[13px] text-ink transition-colors hover:bg-hover"
          >
            ←
          </button>
          <span className="min-w-[140px] text-center text-[15px] font-medium text-ink">
            {monthLabel}
          </span>
          <button
            onClick={next}
            className="rounded-md border border-line px-2 py-1 text-[13px] text-ink transition-colors hover:bg-hover"
          >
            →
          </button>
          <button
            onClick={() => {
              setYear(now.getFullYear());
              setMonth(now.getMonth());
            }}
            className="ml-1 text-[13px] text-muted transition-colors hover:text-ink"
          >
            Today
          </button>
          <span className="ml-2 text-[13px] text-muted">
            <span className="tabular-nums font-medium text-ink">
              {occupancy}%
            </span>{" "}
            occupied
          </span>
        </div>
        <div className="flex rounded-md border border-line p-0.5">
          {(["timeline", "month"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`rounded px-2.5 py-1 text-[13px] capitalize transition-colors ${
                view === v ? "bg-hover text-ink" : "text-muted hover:text-ink"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {view === "timeline" ? (
        <Timeline
          properties={properties}
          reservations={shown}
          daysInMonth={daysInMonth}
          monthStart={monthStart}
          monthEnd={monthEnd}
          todayIso={todayIso}
          onCreate={createOn}
        />
      ) : (
        <MonthGrid
          properties={properties}
          reservations={shown}
          year={year}
          month={month}
          daysInMonth={daysInMonth}
          todayIso={todayIso}
        />
      )}
    </div>
  );
}

function Timeline({
  properties,
  reservations,
  daysInMonth,
  monthStart,
  monthEnd,
  todayIso,
  onCreate,
}: {
  properties: Property[];
  reservations: Reservation[];
  daysInMonth: number;
  monthStart: string;
  monthEnd: string;
  todayIso: string;
  onCreate: (propertyId: string, dateIso: string) => void;
}) {
  // Two sub-columns per day so stays can start/end at mid-day.
  const cols = `160px repeat(${daysInMonth * 2}, minmax(11px, 1fr))`;
  const dayPrefix = monthStart.slice(0, 8); // "YYYY-MM-"
  const todayCol =
    todayIso >= monthStart && todayIso <= monthEnd
      ? Number(todayIso.slice(8, 10))
      : null;

  function occ(propertyId: string): number {
    let covered = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const day = `${dayPrefix}${pad(d)}`;
      if (
        reservations.some(
          (r) =>
            r.property_id === propertyId &&
            r.check_in <= day &&
            day < r.check_out,
        )
      )
        covered += 1;
    }
    return Math.round((covered / daysInMonth) * 100);
  }

  return (
    <div className="card overflow-x-auto">
      <div className="min-w-[760px]">
        {/* header: day numbers */}
        <div
          className="grid border-b border-line"
          style={{ gridTemplateColumns: cols }}
        >
          <div className="px-3 py-2 text-[11px] uppercase tracking-wider text-muted">
            Unit
          </div>
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
            <div
              key={d}
              className={`py-2 text-center text-[11px] tabular-nums ${
                d === todayCol ? "font-semibold text-accent" : "text-faint"
              }`}
              style={{ gridColumn: `${2 * d} / span 2` }}
            >
              {d}
            </div>
          ))}
        </div>

        {properties.map((p) => {
          const rows = reservations.filter((r) => r.property_id === p.id);
          return (
            <div
              key={p.id}
              className="grid items-center border-b border-line/60 last:border-0"
              style={{ gridTemplateColumns: cols, minHeight: "40px" }}
            >
              <div className="flex items-baseline justify-between gap-2 px-3 py-1.5">
                <Link
                  href={`/properties/${p.id}`}
                  className="truncate text-[13px] text-ink hover:text-accent"
                >
                  {p.name}
                </Link>
                <span className="shrink-0 tabular-nums text-[11px] text-faint">
                  {occ(p.id)}%
                </span>
              </div>

              {/* background day cells (gridlines, today). Free days are
                  click-to-create; booked days are inert so a stray click can't
                  double-book. */}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                const dayIso = `${dayPrefix}${pad(d)}`;
                const covered = rows.some(
                  (r) => r.check_in <= dayIso && dayIso < r.check_out,
                );
                const base = `h-full border-l border-line/40 first:border-l-0 ${
                  d === todayCol ? "bg-accent/5" : ""
                }`;
                if (covered) {
                  return (
                    <div
                      key={d}
                      className={base}
                      style={{ gridColumn: `${2 * d} / span 2`, gridRow: 1 }}
                    />
                  );
                }
                return (
                  <button
                    key={d}
                    onClick={() => onCreate(p.id, dayIso)}
                    aria-label={`Add reservation on ${dayIso}`}
                    className={`group/cell relative transition-colors hover:bg-accent/5 ${base}`}
                    style={{ gridColumn: `${2 * d} / span 2`, gridRow: 1 }}
                  >
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] text-faint opacity-0 transition-opacity group-hover/cell:opacity-100">
                      +
                    </span>
                  </button>
                );
              })}

              {/* reservation bars (half-day offsets) */}
              {rows.map((r) => {
                const lastNight = addDaysIso(r.check_out, -1);
                if (lastNight < monthStart || r.check_in > monthEnd)
                  return null;
                const startCol =
                  r.check_in >= monthStart
                    ? 2 * Number(r.check_in.slice(8, 10)) + 1
                    : 2;
                const endCol =
                  r.check_out <= monthEnd
                    ? 2 * Number(r.check_out.slice(8, 10)) + 1
                    : 2 * daysInMonth + 2;
                const startsInMonth = r.check_in >= monthStart;
                const endsInMonth = r.check_out <= monthEnd;
                return (
                  <Link
                    key={r.id}
                    href={`/reservations/${r.id}`}
                    title={`${r.guest_name ?? r.platform}: ${r.check_in} → ${r.check_out}`}
                    className="z-10 flex items-center overflow-hidden px-1.5 text-[11px] text-white"
                    style={{
                      gridColumnStart: startCol,
                      gridColumnEnd: endCol,
                      gridRow: 1,
                      height: "24px",
                      backgroundColor: platformColor(r.platform),
                      borderTopLeftRadius: startsInMonth ? 9999 : 0,
                      borderBottomLeftRadius: startsInMonth ? 9999 : 0,
                      borderTopRightRadius: endsInMonth ? 9999 : 0,
                      borderBottomRightRadius: endsInMonth ? 9999 : 0,
                    }}
                  >
                    <span className="truncate">
                      {r.guest_name || r.platform}
                    </span>
                  </Link>
                );
              })}
            </div>
          );
        })}
        {properties.length === 0 && (
          <div className="px-3 py-10 text-center text-[13px] text-muted">
            Add properties to see the calendar.
          </div>
        )}
      </div>
    </div>
  );
}

function MonthGrid({
  properties,
  reservations,
  year,
  month,
  daysInMonth,
  todayIso,
}: {
  properties: Property[];
  reservations: Reservation[];
  year: number;
  month: number;
  daysInMonth: number;
  todayIso: string;
}) {
  const name = new Map(properties.map((p) => [p.id, p.name]));
  if (properties.length === 0) {
    return (
      <div className="card px-3 py-10 text-center text-[13px] text-muted">
        Add properties to see the calendar.
      </div>
    );
  }
  const firstWeekday = new Date(year, month, 1).getDay(); // 0=Sun
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div
            key={d}
            className="px-2 py-1.5 text-[11px] uppercase tracking-wider text-faint"
          >
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d, i) => {
          const dayIso = d ? iso(year, month, d) : null;
          const dayRes = dayIso
            ? reservations.filter(
                (r) => r.check_in <= dayIso && dayIso < r.check_out,
              )
            : [];
          return (
            <div
              key={i}
              className={`min-h-[88px] border-b border-r border-line/60 p-1.5 ${
                dayIso === todayIso ? "bg-accent/5" : ""
              }`}
            >
              {d && (
                <div
                  className={`mb-1 text-[12px] tabular-nums ${
                    dayIso === todayIso
                      ? "font-semibold text-accent"
                      : "text-faint"
                  }`}
                >
                  {d}
                </div>
              )}
              <div className="space-y-1">
                {dayRes.slice(0, 3).map((r) => (
                  <Link
                    key={r.id}
                    href={`/reservations/${r.id}`}
                    title={`${name.get(r.property_id) ?? ""} · ${r.guest_name ?? r.platform}`}
                    className="block truncate rounded px-1 text-[11px] text-white"
                    style={{ backgroundColor: platformColor(r.platform) }}
                  >
                    {r.guest_name || name.get(r.property_id) || r.platform}
                  </Link>
                ))}
                {dayRes.length > 3 && (
                  <div className="text-[11px] text-faint">
                    +{dayRes.length - 3} more
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
