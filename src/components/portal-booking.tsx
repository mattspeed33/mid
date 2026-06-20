"use client";

import { useEffect, useState, useTransition } from "react";
import { markPortalOpened } from "@/actions/leads";
import {
  submitBookingRequest,
  type PortalData,
  type PortalProperty,
} from "@/actions/portal";
import { formatDate, formatMoney } from "@/lib/format";

export function PortalBooking({
  data,
  token,
}: {
  data: PortalData;
  token: string;
}) {
  const [done, setDone] = useState(false);
  // Which listing is open; null = browse all. Jump straight in when the lead is
  // tied to a property or there's only one listing.
  const [selectedId, setSelectedId] = useState<string | null>(
    data.selectedPropertyId ??
      (data.properties.length === 1 ? data.properties[0].id : null),
  );

  useEffect(() => {
    markPortalOpened(token).catch(() => {});
  }, [token]);

  const firstName = (data.guest.name ?? "").split(" ")[0] || "there";
  const submitted = !!data.request || done;

  if (submitted) {
    return (
      <Shell company={data.companyName}>
        <div className="mx-auto max-w-md py-10 text-center">
          <div
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full text-[26px]"
            style={{ background: "#EAF1E7", color: "#4F6B4A" }}
          >
            ✓
          </div>
          <h1 className="font-serif text-[30px] font-semibold">Request received</h1>
          <p className="mx-auto mt-3 text-[15px] leading-relaxed text-muted">
            Thanks{firstName !== "there" ? `, ${firstName}` : ""} — your host has your
            request and will confirm your dates shortly.
          </p>
          {data.request && (
            <div className="mx-auto mt-6 max-w-sm rounded-[14px] border border-line bg-surface-2 px-5 py-4 text-left text-[14px]">
              <div className="font-semibold text-ink">
                {data.request.propertyName ?? "Your stay"}
              </div>
              <div className="mt-1 tabular-nums text-muted">
                {formatDate(data.request.checkIn)} → {formatDate(data.request.checkOut)}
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

  const selected = data.properties.find((p) => p.id === selectedId) ?? null;

  return (
    <Shell company={data.companyName}>
      {selected ? (
        <Listing
          property={selected}
          data={data}
          token={token}
          onBack={
            data.properties.length > 1 ? () => setSelectedId(null) : undefined
          }
          onSubmitted={() => setDone(true)}
        />
      ) : (
        <Index
          properties={data.properties}
          firstName={firstName}
          onOpen={setSelectedId}
        />
      )}
    </Shell>
  );
}

/* ---------- browse all listings ---------- */

function Index({
  properties,
  firstName,
  onOpen,
}: {
  properties: PortalProperty[];
  firstName: string;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="terra-fade">
      <h1 className="font-serif text-[28px] font-semibold tracking-[-0.01em]">
        Hi {firstName} — here&apos;s what&apos;s available
      </h1>
      <p className="mt-2 text-[14px] text-muted">
        Tap a place to see photos, details, and request your dates.
      </p>
      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {properties.map((p) => (
          <button
            key={p.id}
            onClick={() => onOpen(p.id)}
            className="group text-left"
          >
            <div className="aspect-[4/3] overflow-hidden rounded-[14px] border border-line bg-surface-2">
              {p.photos[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={p.photos[0]}
                  alt={p.name}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                <Placeholder name={p.name} />
              )}
            </div>
            <div className="mt-2.5 font-serif text-[16px] font-semibold text-ink">
              {p.name}
            </div>
            {p.location && (
              <div className="truncate text-[13px] text-muted">{p.location}</div>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[12.5px] text-faint">
              {p.bedrooms != null && <span>{p.bedrooms} bd</span>}
              {p.bathrooms != null && <span>· {p.bathrooms} ba</span>}
              {p.maxGuests != null && <span>· sleeps {p.maxGuests}</span>}
            </div>
            {p.monthlyRent != null && (
              <div className="mt-1 text-[14px] font-semibold text-ink">
                {formatMoney(p.monthlyRent)}
                <span className="text-[12px] font-normal text-faint"> / mo</span>
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- single listing (Airbnb-style) + booking ---------- */

function Listing({
  property,
  data,
  token,
  onBack,
  onSubmitted,
}: {
  property: PortalProperty;
  data: PortalData;
  token: string;
  onBack?: () => void;
  onSubmitted: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);

  const [checkIn, setCheckIn] = useState(data.desired.checkIn ?? "");
  const [checkOut, setCheckOut] = useState(data.desired.checkOut ?? "");
  const [name, setName] = useState(data.guest.name ?? "");
  const [email, setEmail] = useState(data.guest.email ?? "");
  const [phone, setPhone] = useState(data.guest.phone ?? "");
  const [message, setMessage] = useState("");
  const [hasPet, setHasPet] = useState(false);

  const nights =
    checkIn && checkOut && Date.parse(checkOut) > Date.parse(checkIn)
      ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000)
      : 0;
  const canSubmit = nights > 0 && name.trim().length > 0 && !pending;

  function submit() {
    if (!canSubmit) {
      setError(
        nights <= 0 ? "Pick your dates first." : "Add your name so your host can reach you.",
      );
      return;
    }
    start(async () => {
      setError(null);
      const r = await submitBookingRequest(token, {
        propertyId: property.id,
        checkIn,
        checkOut,
        name,
        email,
        phone,
        message,
        bringingPet: hasPet,
      });
      if (r.ok) onSubmitted();
      else setError(r.error ?? "Couldn't submit your request.");
    });
  }

  return (
    <div className="terra-fade">
      {onBack && (
        <button
          onClick={onBack}
          className="mb-4 text-[13px] text-muted transition-colors hover:text-ink"
        >
          ← All listings
        </button>
      )}

      <Gallery photos={property.photos} name={property.name} onOpen={setLightbox} />

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_360px]">
        {/* left: details */}
        <div>
          <h1 className="font-serif text-[26px] font-semibold tracking-[-0.01em] text-ink">
            {property.headline || property.name}
          </h1>
          {property.headline && (
            <div className="mt-0.5 text-[14px] text-muted">{property.name}</div>
          )}
          {property.location && (
            <div className="mt-0.5 text-[14px] text-muted">{property.location}</div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-faint">
            {property.bedrooms != null && <span>{property.bedrooms} bedrooms</span>}
            {property.bathrooms != null && <span>· {property.bathrooms} baths</span>}
            {property.maxGuests != null && <span>· sleeps {property.maxGuests}</span>}
          </div>

          {property.description && (
            <p className="mt-5 whitespace-pre-wrap text-[15px] leading-relaxed text-ink">
              {property.description}
            </p>
          )}

          {property.amenities.length > 0 && (
            <div className="mt-6">
              <h2 className="mb-2 font-serif text-[17px] font-semibold text-ink">
                What this place offers
              </h2>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {property.amenities.map((a, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 text-[14px] text-ink"
                  >
                    <span className="text-income">✓</span>
                    {a}
                  </div>
                ))}
              </div>
            </div>
          )}

          {property.location && (
            <div className="mt-6">
              <h2 className="mb-2 font-serif text-[17px] font-semibold text-ink">
                Where you&apos;ll be
              </h2>
              <div className="overflow-hidden rounded-[14px] border border-line">
                <iframe
                  title={`Map of ${property.name}`}
                  src={`https://www.google.com/maps?q=${encodeURIComponent(
                    property.location,
                  )}&output=embed`}
                  className="h-72 w-full"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
              <div className="mt-1.5 text-[13px] text-muted">{property.location}</div>
            </div>
          )}

          {(property.checkInTime || property.checkOutTime || property.parking) && (
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-1 text-[13.5px] text-muted">
              {property.checkInTime && <span>Check-in {property.checkInTime}</span>}
              {property.checkOutTime && <span>Check-out {property.checkOutTime}</span>}
              {property.parking && <span>Parking: {property.parking}</span>}
            </div>
          )}

          {property.houseRules && (
            <div className="mt-4 text-[13.5px] leading-relaxed text-muted">
              <span className="font-semibold text-ink">House rules:</span>{" "}
              {property.houseRules}
            </div>
          )}
        </div>

        {/* right: sticky booking card */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <div className="card p-5">
            {property.monthlyRent != null && (
              <div className="mb-3 text-[18px] font-semibold text-ink">
                {formatMoney(property.monthlyRent)}
                <span className="text-[13px] font-normal text-faint"> / month</span>
              </div>
            )}
            <BookingCalendar
              ranges={property.bookedRanges}
              checkIn={checkIn}
              checkOut={checkOut}
              onChange={(ci, co) => {
                setCheckIn(ci);
                setCheckOut(co);
              }}
            />
            <div className="mt-3 flex items-center justify-between text-[13.5px]">
              <span className="text-muted">
                {checkIn ? formatDate(checkIn) : "Check-in"} →{" "}
                {checkOut ? formatDate(checkOut) : "Check-out"}
              </span>
              {nights > 0 && <span className="text-faint">{nights} nights</span>}
            </div>

            {nights > 0 && property.petFee != null && property.petFee > 0 && (
              <div className="mt-3">
                <PetToggle value={hasPet} onChange={setHasPet} fee={property.petFee} />
              </div>
            )}
            {nights > 0 && (
              <div className="mt-3">
                <PriceBreakdown selected={property} nights={nights} pet={hasPet} />
              </div>
            )}

            <div className="mt-4 space-y-2.5 border-t border-line pt-4">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={INPUT}
                placeholder="Your name"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={INPUT}
                placeholder="Email"
              />
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={INPUT}
                placeholder="Phone (optional)"
              />
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={2}
                className={`${INPUT} resize-y leading-relaxed`}
                placeholder="Message to your host (optional)"
              />
            </div>

            {error && <p className="mt-3 text-[13px] text-expense">{error}</p>}

            <button
              onClick={submit}
              disabled={pending}
              className="btn btn-accent mt-4 w-full py-2.5 text-[14px] disabled:opacity-50"
            >
              {pending ? "Sending…" : "Request to book"}
            </button>
            <p className="mt-2 text-center text-[11.5px] text-faint">
              Your host confirms availability — nothing&apos;s charged now.
            </p>
          </div>
        </div>
      </div>

      {lightbox != null && property.photos[lightbox] && (
        <Lightbox
          photos={property.photos}
          index={lightbox}
          onChange={setLightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}

/* ---------- gallery + lightbox ---------- */

function Gallery({
  photos,
  name,
  onOpen,
}: {
  photos: string[];
  name: string;
  onOpen: (i: number) => void;
}) {
  if (photos.length === 0) {
    return (
      <div className="aspect-[16/7] overflow-hidden rounded-[16px] border border-line bg-surface-2">
        <Placeholder name={name} />
      </div>
    );
  }
  const rest = photos.slice(1, 5);
  return (
    <div className="grid h-[clamp(220px,38vw,440px)] grid-cols-1 gap-2 overflow-hidden rounded-[16px] sm:grid-cols-2">
      <button
        onClick={() => onOpen(0)}
        className="relative h-full overflow-hidden border border-line"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photos[0]} alt={name} className="h-full w-full object-cover" />
      </button>
      {rest.length > 0 && (
        <div className="hidden grid-cols-2 gap-2 sm:grid">
          {rest.map((url, i) => (
            <button
              key={i}
              onClick={() => onOpen(i + 1)}
              className="relative overflow-hidden border border-line"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="h-full w-full object-cover" />
              {i === rest.length - 1 && photos.length > 5 && (
                <span className="absolute inset-0 flex items-center justify-center bg-ink/45 text-[14px] font-semibold text-white">
                  +{photos.length - 5} photos
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Lightbox({
  photos,
  index,
  onChange,
  onClose,
}: {
  photos: string[];
  index: number;
  onChange: (i: number) => void;
  onClose: () => void;
}) {
  const prev = () => onChange((index - 1 + photos.length) % photos.length);
  const next = () => onChange((index + 1) % photos.length);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/90 p-4"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute right-4 top-4 text-[22px] text-white/80 hover:text-white"
        aria-label="Close"
      >
        ✕
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          prev();
        }}
        className="absolute left-3 text-[30px] text-white/70 hover:text-white"
        aria-label="Previous"
      >
        ‹
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photos[index]}
        alt=""
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88vh] max-w-[92vw] rounded-[10px] object-contain"
      />
      <button
        onClick={(e) => {
          e.stopPropagation();
          next();
        }}
        className="absolute right-3 text-[30px] text-white/70 hover:text-white"
        aria-label="Next"
      >
        ›
      </button>
      <span className="absolute bottom-4 text-[12px] text-white/70">
        {index + 1} / {photos.length}
      </span>
    </div>
  );
}

function Placeholder({ name }: { name: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-surface-2 font-serif text-[40px] font-semibold text-faint">
      {(name[0] || "?").toUpperCase()}
    </div>
  );
}

/* ---------- shell ---------- */

function Shell({
  company,
  children,
}: {
  company: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-surface/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center px-6 py-3.5">
          <span className="eyebrow">{company}</span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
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
    ? new Date(Number(checkIn.slice(0, 4)), Number(checkIn.slice(5, 7)) - 1, 1)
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

  const previewEnd =
    checkIn && !checkOut && hovered && hovered > checkIn && !rangeHasBooked(checkIn, hovered)
      ? hovered
      : null;

  return (
    <div className="rounded-[12px] border border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          onClick={() => setView(new Date(y, mo - 1, 1))}
          disabled={atCurrentMonth}
          className="rounded-md px-2 py-1 text-[15px] text-muted transition-colors hover:text-ink disabled:opacity-30"
          aria-label="Previous month"
        >
          ‹
        </button>
        <div className="font-serif text-[15px] font-semibold">{monthLabel}</div>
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
          else if (inRange)
            style = {
              background: "var(--color-accent-soft)",
              color: "var(--color-accent-strong)",
            };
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
      <div className="rounded-[12px] border border-line bg-surface-2 p-3 text-[13px] text-muted">
        Your host will share the total for these dates.
      </div>
    );
  }
  const rent = Math.round(nights * (selected.monthlyRent / 30.44) * 100) / 100;
  const cleaning = selected.cleaningFee ?? 0;
  const petFee = pet ? (selected.petFee ?? 0) : 0;
  const total = Math.round((rent + cleaning + petFee) * 100) / 100;
  return (
    <div className="rounded-[12px] border border-line bg-surface-2 p-3 text-[13.5px]">
      <Line label={`Rent · ${nights} nights`} value={formatMoney(rent)} />
      {cleaning > 0 && <Line label="Cleaning fee" value={formatMoney(cleaning)} />}
      {petFee > 0 && <Line label="Pet fee" value={formatMoney(petFee)} />}
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <span className="font-semibold text-ink">Estimated total</span>
        <span className="font-semibold tabular-nums text-ink">{formatMoney(total)}</span>
      </div>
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
    <div className="flex items-center justify-between rounded-[12px] border border-line bg-surface-2 px-3.5 py-2.5 text-[13.5px]">
      <div>
        <div className="font-medium text-ink">Bringing a pet?</div>
        <div className="text-[12px] text-faint">A {formatMoney(fee)} pet fee applies.</div>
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
              className="px-3.5 py-1.5 text-[13px] font-medium transition-colors"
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
  "w-full rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-[14px] text-ink outline-none transition-colors focus:border-accent";
