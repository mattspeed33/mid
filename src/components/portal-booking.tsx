"use client";

import { useEffect, useState, useTransition } from "react";
import { markPortalOpened } from "@/actions/leads";
import {
  submitBookingRequest,
  type PortalData,
  type PortalProperty,
} from "@/actions/portal";
import { formatDate, formatMoney } from "@/lib/format";

// Typeform-style booking flow: one or two questions per screen, Next to advance.
type StepKey = "property" | "dates" | "contact" | "details" | "review";
const STEPS: StepKey[] = ["property", "dates", "contact", "details", "review"];

export function PortalBooking({
  data,
  token,
}: {
  data: PortalData;
  token: string;
}) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  const [selectedId, setSelectedId] = useState(
    data.selectedPropertyId ?? data.properties[0]?.id ?? "",
  );
  const [checkIn, setCheckIn] = useState(data.desired.checkIn ?? "");
  const [checkOut, setCheckOut] = useState(data.desired.checkOut ?? "");
  const [name, setName] = useState(data.guest.name ?? "");
  const [email, setEmail] = useState(data.guest.email ?? "");
  const [phone, setPhone] = useState(data.guest.phone ?? "");
  const [message, setMessage] = useState("");
  const [hasPet, setHasPet] = useState(false);

  useEffect(() => {
    markPortalOpened(token).catch(() => {});
  }, [token]);

  const selected = data.properties.find((p) => p.id === selectedId) ?? null;
  const firstName = (data.guest.name ?? "").split(" ")[0] || "there";
  const submitted = !!data.request || done;

  const nights =
    checkIn && checkOut && Date.parse(checkOut) > Date.parse(checkIn)
      ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000)
      : 0;
  const estimate =
    selected && selected.monthlyRent != null && nights > 0
      ? Math.round(
          (nights * (selected.monthlyRent / 30.44) +
            (selected.cleaningFee ?? 0) +
            (hasPet ? (selected.petFee ?? 0) : 0)) *
            100,
        ) / 100
      : null;

  const key = STEPS[step];
  const canNext =
    key === "property"
      ? !!selectedId
      : key === "dates"
        ? nights > 0
        : key === "contact"
          ? name.trim().length > 0
          : true;
  const isLast = step === STEPS.length - 1;

  function next() {
    if (!canNext) return;
    if (isLast) submit();
    else setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }
  function back() {
    setStep((s) => Math.max(s - 1, 0));
  }
  function submit() {
    start(async () => {
      setError(null);
      const r = await submitBookingRequest(token, {
        propertyId: selectedId,
        checkIn,
        checkOut,
        name,
        email,
        phone,
        message,
        bringingPet: hasPet,
      });
      if (r.ok) setDone(true);
      else setError(r.error ?? "Couldn't submit your request.");
    });
  }

  /* ---------- terminal states ---------- */
  if (submitted) {
    return (
      <Shell company={data.companyName}>
        <div className="text-center">
          <div
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full text-[26px]"
            style={{ background: "#EAF1E7", color: "#4F6B4A" }}
          >
            ✓
          </div>
          <h1 className="font-serif text-[30px] font-semibold">
            Request received
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-muted">
            Thanks{firstName !== "there" ? `, ${firstName}` : ""} — your host has
            your request and will confirm your dates shortly.
          </p>
          {data.request && (
            <div className="mx-auto mt-6 max-w-sm rounded-[14px] border border-line bg-surface-2 px-5 py-4 text-left text-[14px]">
              <div className="font-semibold text-ink">
                {data.request.propertyName ?? "Your stay"}
              </div>
              <div className="mt-1 tabular-nums text-muted">
                {formatDate(data.request.checkIn)} →{" "}
                {formatDate(data.request.checkOut)}
              </div>
            </div>
          )}
        </div>
      </Shell>
    );
  }

  if (data.properties.length === 0) {
    return (
      <Shell company={data.companyName}>
        <div className="card border-dashed py-12 text-center text-[15px] text-muted">
          No listings are available right now — your host will be in touch.
        </div>
      </Shell>
    );
  }

  return (
    <Shell company={data.companyName}>
      {/* progress */}
      <div className="mb-8">
        <div className="mb-2 flex items-center justify-between text-[12px] text-faint">
          <span>
            Step {step + 1} of {STEPS.length}
          </span>
          {estimate != null && key !== "property" && (
            <span className="tabular-nums">
              {nights} nights · ~{formatMoney(estimate)}
            </span>
          )}
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: `${((step + 1) / STEPS.length) * 100}%`,
              background: "var(--color-accent)",
              transitionTimingFunction: "var(--ease-out-quint)",
            }}
          />
        </div>
      </div>

      {/* step content */}
      <div
        key={key}
        style={{ animation: "terraSlideIn .35s var(--ease-out-quint)" }}
      >
        {key === "property" && (
          <Step
            q={`Hi ${firstName} — which place interests you?`}
            hint="Pick the home you'd like to stay in."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {data.properties.map((p) => {
                const active = p.id === selectedId;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedId(p.id)}
                    className="card p-4 text-left transition-shadow"
                    style={{
                      boxShadow: active
                        ? "0 0 0 1.5px var(--color-accent), var(--shadow-card)"
                        : undefined,
                    }}
                  >
                    <div className="font-serif text-[17px] font-semibold text-ink">
                      {p.name}
                    </div>
                    {p.location && (
                      <div className="mt-0.5 truncate text-[13px] text-muted">
                        {p.location}
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-faint">
                      {p.bedrooms != null && <span>{p.bedrooms} bd</span>}
                      {p.bathrooms != null && <span>{p.bathrooms} ba</span>}
                      {p.maxGuests != null && <span>sleeps {p.maxGuests}</span>}
                    </div>
                    {p.monthlyRent != null && (
                      <div className="mt-2 text-[14px] font-semibold text-ink">
                        {formatMoney(p.monthlyRent)}
                        <span className="text-[12px] font-normal text-faint">
                          {" "}
                          / mo
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            {selected && (
              <div className="mt-3 rounded-[14px] border border-line bg-surface-2 p-4 text-[13px] text-muted">
                <div className="flex flex-wrap gap-3">
                  {selected.checkInTime && (
                    <span>Check-in {selected.checkInTime}</span>
                  )}
                  {selected.checkOutTime && (
                    <span>Check-out {selected.checkOutTime}</span>
                  )}
                  {selected.parking && <span>Parking: {selected.parking}</span>}
                </div>
                {selected.amenities.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selected.amenities.map((a, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-surface px-2.5 py-1 text-[12px] font-medium text-muted"
                      >
                        {a}
                      </span>
                    ))}
                  </div>
                )}
                {selected.houseRules && (
                  <p className="mt-2 leading-relaxed">
                    <span className="font-semibold text-ink">House rules:</span>{" "}
                    {selected.houseRules}
                  </p>
                )}
              </div>
            )}
          </Step>
        )}

        {key === "dates" && (
          <Step
            q="When would you like to stay?"
            hint={
              checkIn && !checkOut
                ? "Now pick your check-out date."
                : "Pick your check-in, then check-out. Booked dates are blocked."
            }
          >
            <BookingCalendar
              ranges={selected?.bookedRanges ?? []}
              checkIn={checkIn}
              checkOut={checkOut}
              onChange={(ci, co) => {
                setCheckIn(ci);
                setCheckOut(co);
              }}
            />
            <div className="mt-3 flex items-center justify-between text-[14px]">
              <span className="text-muted">
                {checkIn ? formatDate(checkIn) : "Check-in"} →{" "}
                {checkOut ? formatDate(checkOut) : "Check-out"}
              </span>
              {nights > 0 && <span className="text-faint">{nights} nights</span>}
            </div>
            {nights > 0 && (
              <div className="mt-3 space-y-3">
                {selected?.petFee != null && selected.petFee > 0 && (
                  <PetToggle
                    value={hasPet}
                    onChange={setHasPet}
                    fee={selected.petFee}
                  />
                )}
                <PriceBreakdown
                  selected={selected}
                  nights={nights}
                  pet={hasPet}
                />
              </div>
            )}
          </Step>
        )}

        {key === "contact" && (
          <Step
            q="How can your host reach you?"
            hint="So they can confirm your booking."
            onEnter={next}
          >
            <div className="space-y-3">
              <Field label="Name">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={INPUT}
                  placeholder="Your full name"
                  autoFocus
                />
              </Field>
              <Field label="Email">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={INPUT}
                  placeholder="you@email.com"
                />
              </Field>
            </div>
          </Step>
        )}

        {key === "details" && (
          <Step
            q="Anything else?"
            hint="Optional — a phone number and a note for your host."
          >
            <div className="space-y-3">
              <Field label="Phone (optional)">
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={INPUT}
                  placeholder="(555) 555-5555"
                  autoFocus
                />
              </Field>
              <Field label="Message (optional)">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={3}
                  className={`${INPUT} resize-y leading-relaxed`}
                  placeholder="Tell your host anything that helps…"
                />
              </Field>
            </div>
          </Step>
        )}

        {key === "review" && (
          <Step q="Ready to send?" hint="Your host will confirm availability — nothing's due now.">
            <div className="rounded-[14px] border border-line bg-surface-2 p-5 text-[14px]">
              <ReviewRow label="Place" value={selected?.name ?? "—"} />
              <ReviewRow
                label="Dates"
                value={
                  checkIn && checkOut
                    ? `${formatDate(checkIn)} → ${formatDate(checkOut)}${nights ? ` · ${nights} nights` : ""}`
                    : "—"
                }
              />
              <ReviewRow label="Name" value={name || "—"} />
              <ReviewRow label="Email" value={email || "—"} />
              {phone && <ReviewRow label="Phone" value={phone} />}
              {selected?.petFee != null && selected.petFee > 0 && (
                <ReviewRow label="Pet" value={hasPet ? "Yes" : "No"} />
              )}
              {message && <ReviewRow label="Note" value={message} />}
            </div>
            {nights > 0 && (
              <div className="mt-3">
                <PriceBreakdown
                  selected={selected}
                  nights={nights}
                  pet={hasPet}
                />
              </div>
            )}
          </Step>
        )}
      </div>

      {error && <p className="mt-4 text-[13px] text-expense">{error}</p>}

      {/* nav */}
      <div className="mt-8 flex items-center justify-between">
        {step > 0 ? (
          <button
            onClick={back}
            disabled={pending}
            className="text-[14px] text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            ← Back
          </button>
        ) : (
          <span />
        )}
        <button
          onClick={next}
          disabled={!canNext || pending}
          className="btn btn-primary px-6 py-2.5 text-[14px] disabled:opacity-50"
        >
          {isLast ? (pending ? "Sending…" : "Request booking") : "Next →"}
        </button>
      </div>
    </Shell>
  );
}

/* ---------- pieces ---------- */

function Shell({
  company,
  children,
}: {
  company: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 py-12">
      <div className="eyebrow mb-6">Nº — · Your stay · {company}</div>
      <div className="terra-fade">{children}</div>
    </div>
  );
}

function Step({
  q,
  hint,
  onEnter,
  children,
}: {
  q: string;
  hint?: string;
  onEnter?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      onKeyDown={(e) => {
        if (
          onEnter &&
          e.key === "Enter" &&
          (e.target as HTMLElement).tagName !== "TEXTAREA"
        ) {
          e.preventDefault();
          onEnter();
        }
      }}
    >
      <h1 className="font-serif text-[27px] font-semibold leading-tight tracking-[-0.01em]">
        {q}
      </h1>
      {hint && <p className="mt-2 text-[14px] text-muted">{hint}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line/70 py-2 last:border-0">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="text-right font-medium text-ink">{value}</span>
    </div>
  );
}

/* ---------- availability calendar ---------- */

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function iso(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function BookingCalendar({
  ranges,
  checkIn,
  checkOut,
  onChange,
}: {
  ranges: { start: string; end: string }[];
  checkIn: string;
  checkOut: string;
  onChange: (checkIn: string, checkOut: string) => void;
}) {
  const today = new Date();
  const todayStr = iso(today);
  const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
  const initial = checkIn
    ? new Date(
        Number(checkIn.slice(0, 4)),
        Number(checkIn.slice(5, 7)) - 1,
        1,
      )
    : monthStart(today);
  const [view, setView] = useState(initial);
  const [hovered, setHovered] = useState<string | null>(null);

  const isBooked = (d: string) => ranges.some((r) => r.start <= d && d < r.end);
  const rangeHasBooked = (ci: string, co: string) =>
    ranges.some((r) => r.start < co && r.end > ci);

  function pick(d: string) {
    if (d < todayStr || isBooked(d)) return;
    if (!checkIn || (checkIn && checkOut)) return onChange(d, "");
    if (d <= checkIn) return onChange(d, "");
    if (rangeHasBooked(checkIn, d)) return onChange(d, ""); // restart — can't span a booked day
    onChange(checkIn, d);
  }

  const y = view.getFullYear();
  const mo = view.getMonth();
  const firstWeekday = new Date(y, mo, 1).getDay();
  const days = new Date(y, mo + 1, 0).getDate();
  const monthLabel = view.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const atCurrentMonth = y === today.getFullYear() && mo === today.getMonth();

  // Live hover preview: while choosing check-out, fill the range to the hovered
  // day (only when that range doesn't span a booked day).
  const previewEnd =
    checkIn && !checkOut && hovered && hovered > checkIn && !rangeHasBooked(checkIn, hovered)
      ? hovered
      : null;

  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <button
          onClick={() => setView(new Date(y, mo - 1, 1))}
          disabled={atCurrentMonth}
          className="rounded-md px-2 py-1 text-[15px] text-muted transition-colors hover:text-ink disabled:opacity-30"
          aria-label="Previous month"
        >
          ‹
        </button>
        <div className="font-serif text-[16px] font-semibold">{monthLabel}</div>
        <button
          onClick={() => setView(new Date(y, mo + 1, 1))}
          className="rounded-md px-2 py-1 text-[15px] text-muted transition-colors hover:text-ink"
          aria-label="Next month"
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-faint">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <div key={i} className="py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" onMouseLeave={() => setHovered(null)}>
        {Array.from({ length: firstWeekday }, (_, i) => (
          <div key={`b${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
          const ds = `${y}-${pad(mo + 1)}-${pad(d)}`;
          const past = ds < todayStr;
          const booked = isBooked(ds);
          const disabled = past || booked;
          const end = checkOut || previewEnd;
          const isCI = ds === checkIn;
          const isCO = ds === checkOut || ds === previewEnd;
          const inRange = !!checkIn && !!end && ds > checkIn && ds < end;
          let style: React.CSSProperties = {};
          if (isCI || isCO) style = { background: "var(--color-accent)", color: "#fff" };
          else if (inRange) style = { background: "var(--color-accent-soft)", color: "var(--color-accent-strong)" };
          return (
            <button
              key={d}
              onClick={() => pick(ds)}
              onMouseEnter={() => setHovered(disabled ? null : ds)}
              disabled={disabled}
              className={`h-9 rounded-md text-[13px] tabular-nums transition-colors ${
                disabled
                  ? booked
                    ? "cursor-not-allowed text-faint line-through"
                    : "cursor-not-allowed text-faint/60"
                  : "text-ink hover:bg-hover"
              }`}
              style={style}
              title={booked ? "Booked" : undefined}
            >
              {d}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-3 text-[11px] text-faint">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded" style={{ background: "var(--color-accent)" }} />
          Selected
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="text-faint line-through">00</span> Booked
        </span>
      </div>
    </div>
  );
}

function PriceBreakdown({
  selected,
  nights,
  pet,
}: {
  selected: PortalProperty | null;
  nights: number;
  pet: boolean;
}) {
  if (!selected || nights <= 0) return null;
  if (selected.monthlyRent == null) {
    return (
      <div className="rounded-[14px] border border-line bg-surface-2 p-4 text-[13px] text-muted">
        Your host will share the total for these dates.
      </div>
    );
  }
  const rent = Math.round(nights * (selected.monthlyRent / 30.44) * 100) / 100;
  const cleaning = selected.cleaningFee ?? 0;
  const petFee = pet ? (selected.petFee ?? 0) : 0;
  const total = Math.round((rent + cleaning + petFee) * 100) / 100;
  return (
    <div className="rounded-[14px] border border-line bg-surface-2 p-4 text-[14px]">
      <Line label={`Rent · ${nights} nights`} value={formatMoney(rent)} />
      {cleaning > 0 && <Line label="Cleaning fee" value={formatMoney(cleaning)} />}
      {petFee > 0 && <Line label="Pet fee" value={formatMoney(petFee)} />}
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <span className="font-semibold text-ink">Estimated total</span>
        <span className="font-semibold tabular-nums text-ink">
          {formatMoney(total)}
        </span>
      </div>
      <p className="mt-2 text-[11.5px] text-faint">
        Estimate — your host confirms the final total. Nothing&apos;s charged now.
      </p>
    </div>
  );
}

function PetToggle({
  value,
  onChange,
  fee,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  fee: number;
}) {
  return (
    <div className="flex items-center justify-between rounded-[14px] border border-line bg-surface-2 px-4 py-3 text-[14px]">
      <div>
        <div className="font-medium text-ink">Bringing a pet?</div>
        <div className="text-[12px] text-faint">
          A {formatMoney(fee)} pet fee applies.
        </div>
      </div>
      <div className="flex overflow-hidden rounded-full border border-line-strong">
        {[
          { label: "No", v: false },
          { label: "Yes", v: true },
        ].map((opt) => {
          const on = value === opt.v;
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => onChange(opt.v)}
              className="px-4 py-1.5 text-[13px] font-medium transition-colors"
              style={{
                background: on ? "var(--color-accent)" : "transparent",
                color: on ? "#fff" : "var(--color-muted)",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-muted">{label}</span>
      <span className="tabular-nums text-ink">{value}</span>
    </div>
  );
}

const INPUT =
  "w-full rounded-[10px] border border-line-strong bg-surface px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors focus:border-accent";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] text-muted">{label}</span>
      {children}
    </label>
  );
}
