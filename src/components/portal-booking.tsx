"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { markPortalOpened } from "@/actions/leads";
import {
  submitBookingRequest,
  type PortalData,
  type PortalProperty,
} from "@/actions/portal";
import { formatDate, formatMoney } from "@/lib/format";
import {
  buildMonthlyPlan,
  computeReservationTotal,
  nightsBetween,
} from "@/lib/pricing";
import type { MapPoint } from "./portal-map";

// Leaflet touches `window`, so load the map only on the client (this component is
// already "use client", so ssr:false is allowed here).
const PortalMap = dynamic(() => import("./portal-map").then((m) => m.PortalMap), {
  ssr: false,
  loading: () => <div className="skeleton h-full w-full" aria-hidden />,
});

// Compact price for map pins / chips: "$2,400" (no cents).
function priceLabel(rent: number | null): string {
  return rent != null ? `$${Math.round(rent).toLocaleString()}` : "View";
}

// Approximate map pins for properties that have been geocoded.
function mapPoints(properties: PortalProperty[]): MapPoint[] {
  return properties
    .filter((p) => p.lat != null && p.lng != null)
    .map((p) => ({
      id: p.id,
      lat: p.lat as number,
      lng: p.lng as number,
      label: priceLabel(p.monthlyRent),
    }));
}

export function PortalBooking({
  data,
  token,
  initialPropertyId,
}: {
  data: PortalData;
  token: string;
  initialPropertyId?: string | null;
}) {
  const [done, setDone] = useState(false);
  // Set when a guest whose request was declined chooses to try other dates.
  const [pickingAgain, setPickingAgain] = useState(false);
  // Which listing is open; null = browse all. The open listing is reflected in the
  // URL (?p=, resolved server-side into initialPropertyId) so Back and refresh
  // behave. Otherwise jump straight in when the lead is tied to a property or
  // there's only one listing.
  const initialId =
    initialPropertyId ??
    data.selectedPropertyId ??
    (data.properties.length === 1 ? data.properties[0].id : null);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);

  useEffect(() => {
    markPortalOpened(token).catch(() => {});
  }, [token]);

  // Keep Back/forward working: subscribe to popstate and follow ?p=.
  useEffect(() => {
    const onPop = () =>
      setSelectedId(new URLSearchParams(window.location.search).get("p"));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function open(id: string) {
    setSelectedId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("p", id);
    window.history.pushState({}, "", url);
  }
  function back() {
    setSelectedId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("p");
    window.history.pushState({}, "", url);
  }

  const firstName = (data.guest.name ?? "").split(" ")[0] || "there";
  // A declined guest isn't finished with us — they can pick different dates,
  // so the status screen offers a way back into browsing instead of dead-ending.
  const submitted = (!!data.request && !pickingAgain) || done;
  // `data` is the server snapshot from page load. Once they've submitted in
  // this session it's stale, and trusting it would show a guest who just
  // re-requested after a decline the "not available" screen again.
  const status = done ? "Requested" : (data.request?.status ?? null);
  const summary = done ? null : data.request;

  if (submitted) {
    const declined = status === "Declined";
    const confirmed = status === "Confirmed";
    const mark = declined ? { bg: "#FBE7DE", fg: "#C24A20", glyph: "—" }
      : { bg: "#EAF1E7", fg: "#4F6B4A", glyph: "✓" };
    const heading = declined
      ? "Dates not available"
      : confirmed
        ? "You're booked"
        : "Request received";
    const blurb = declined
      ? `Sorry${firstName !== "there" ? `, ${firstName}` : ""} — your host can't take these dates.${summary?.declineReason ? ` ${summary.declineReason}` : ""} You're welcome to try a different window.`
      : confirmed
        ? `You're all set${firstName !== "there" ? `, ${firstName}` : ""} — your host will follow up with the lease and payment details.`
        : `Thanks${firstName !== "there" ? `, ${firstName}` : ""} — your host has your request and will confirm your dates shortly.`;

    return (
      <Shell company={data.companyName}>
        <div className="mx-auto max-w-md py-10 text-center">
          <div
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full text-[26px]"
            style={{ background: mark.bg, color: mark.fg }}
          >
            {mark.glyph}
          </div>
          <h1 className="font-sans text-[30px] font-semibold tracking-[-0.01em]">
            {heading}
          </h1>
          <p className="mx-auto mt-3 text-[15px] leading-relaxed text-muted">
            {blurb}
          </p>
          {summary && (
            <div className="mx-auto mt-6 max-w-sm rounded-[14px] border border-line bg-surface-2 px-5 py-4 text-left text-[14px]">
              <div className="font-semibold text-ink">
                {summary.propertyName ?? "Your stay"}
              </div>
              <div className="mt-1 tabular-nums text-muted">
                {formatDate(summary.checkIn)} → {formatDate(summary.checkOut)}
              </div>
            </div>
          )}
          {declined && data.properties.length > 0 && (
            <button
              onClick={() => setPickingAgain(true)}
              className="btn btn-primary mt-6"
            >
              Choose different dates
            </button>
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
          key={selected.id}
          property={selected}
          data={data}
          token={token}
          onBack={data.properties.length > 1 ? back : undefined}
          onSubmitted={() => setDone(true)}
        />
      ) : (
        <Index properties={data.properties} firstName={firstName} onOpen={open} />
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
  const [hovered, setHovered] = useState<string | null>(null);
  const [showMapMobile, setShowMapMobile] = useState(false);
  const points = mapPoints(properties);
  const hasMap = points.length > 0;
  const count = properties.length;

  return (
    <div className="terra-fade">
      <div className="mb-5">
        <h1 className="text-[26px] font-bold tracking-[-0.02em] text-ink sm:text-[30px]">
          Hi {firstName} — find your stay
        </h1>
        <p className="mt-1.5 text-[15px] text-muted">
          {count} {count === 1 ? "place" : "places"} available · tap one for photos,
          details, and to request your dates.
        </p>
      </div>

      <div
        className={
          hasMap
            ? "lg:grid lg:grid-cols-[1fr_minmax(360px,40%)] lg:gap-8"
            : undefined
        }
      >
        {/* listings column */}
        <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2">
          {properties.map((p) => (
            <ListingCard
              key={p.id}
              property={p}
              active={hovered === p.id}
              onOpen={() => onOpen(p.id)}
              onHover={(on) => setHovered(on ? p.id : null)}
            />
          ))}
        </div>

        {/* sticky desktop map */}
        {hasMap && (
          <div className="hidden lg:block">
            <div className="sticky top-[84px] h-[calc(100vh-108px)] overflow-hidden rounded-[18px] border border-line shadow-[var(--shadow-card)]">
              <PortalMap
                mode="browse"
                points={points}
                activeId={hovered}
                onOpen={onOpen}
                onHover={setHovered}
              />
            </div>
          </div>
        )}
      </div>

      {/* mobile: floating Map toggle + full-screen map */}
      {hasMap && (
        <div className="lg:hidden">
          {!showMapMobile && (
            <button
              onClick={() => setShowMapMobile(true)}
              className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-ink px-5 py-3 text-[14px] font-semibold text-white shadow-[0_6px_20px_rgba(0,0,0,0.28)]"
              style={{ zIndex: "var(--z-sticky)" }}
            >
              Map ◳
            </button>
          )}
          {showMapMobile && (
            <div className="fixed inset-0 bg-surface" style={{ zIndex: "var(--z-toast)" }}>
              <PortalMap
                mode="browse"
                points={points}
                onOpen={(id) => {
                  setShowMapMobile(false);
                  onOpen(id);
                }}
              />
              <button
                onClick={() => setShowMapMobile(false)}
                className="absolute left-1/2 top-4 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_20px_rgba(0,0,0,0.28)]"
                style={{ zIndex: "var(--z-tooltip)" }}
              >
                ☰ List
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ListingCard({
  property: p,
  active,
  onOpen,
  onHover,
}: {
  property: PortalProperty;
  active: boolean;
  onOpen: () => void;
  onHover: (on: boolean) => void;
}) {
  const [liked, setLiked] = useState(false);
  return (
    <button
      onClick={onOpen}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={() => onHover(false)}
      className="group text-left"
    >
      <div
        className={`relative aspect-[20/19] overflow-hidden rounded-[16px] bg-surface-2 ${
          active ? "ring-2 ring-ink/10" : ""
        }`}
      >
        {p.photos[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={p.photos[0]}
            alt={p.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <Placeholder name={p.name} />
        )}
        {/* cosmetic favorite — an Airbnb hallmark, no persistence */}
        <span
          role="button"
          tabIndex={-1}
          aria-label={liked ? "Saved" : "Save"}
          onClick={(e) => {
            e.stopPropagation();
            setLiked((v) => !v);
          }}
          className="absolute right-3 top-3 text-[22px] leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] transition-transform hover:scale-110"
          style={{ color: liked ? "var(--color-accent)" : "rgba(255,255,255,0.92)" }}
        >
          {liked ? "♥" : "♡"}
        </span>
      </div>
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ink">{p.name}</div>
          {p.location && (
            <div className="truncate text-[14px] text-muted">{areaOf(p.location)}</div>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            {p.bedrooms != null && <span>{p.bedrooms} bd</span>}
            {p.bathrooms != null && <span>· {p.bathrooms} ba</span>}
            {p.maxGuests != null && <span>· sleeps {p.maxGuests}</span>}
          </div>
        </div>
      </div>
      {p.monthlyRent != null && (
        <div className="mt-1 text-[15px] text-ink">
          <span className="font-semibold">{formatMoney(p.monthlyRent)}</span>
          <span className="text-[14px] text-muted"> / month</span>
        </div>
      )}
    </button>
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
  const [showContact, setShowContact] = useState(false);

  const [checkIn, setCheckIn] = useState(data.desired.checkIn ?? "");
  const [checkOut, setCheckOut] = useState(data.desired.checkOut ?? "");
  const [name, setName] = useState(data.guest.name ?? "");
  const [email, setEmail] = useState(data.guest.email ?? "");
  const [phone, setPhone] = useState(data.guest.phone ?? "");
  const [message, setMessage] = useState("");
  const [hasPet, setHasPet] = useState(false);
  const [guests, setGuests] = useState(1);

  const minStay = data.minStayNights ?? null;

  const bookingRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const contactRef = useRef<HTMLDivElement>(null);

  const nights =
    checkIn && checkOut && Date.parse(checkOut) > Date.parse(checkIn)
      ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000)
      : 0;
  const total = estimateTotal(
    property,
    checkIn,
    checkOut,
    hasPet,
    data.rentDaysBasis,
  );

  function scrollTo(ref: React.RefObject<HTMLElement | null>) {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // Sticky-bar / "Request to book" advance: need dates first, then reveal contact.
  function advance() {
    if (nights <= 0) {
      scrollTo(calendarRef);
      return;
    }
    setShowContact(true);
    requestAnimationFrame(() => scrollTo(contactRef));
  }

  function submit() {
    if (nights <= 0) return setError("Pick your dates first.");
    if (!name.trim()) return setError("Add your name so your host can reach you.");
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
        guests,
      });
      if (r.ok) onSubmitted();
      else setError(r.error ?? "Couldn't submit your request.");
    });
  }

  const description =
    property.description?.trim() || fallbackBlurb(property);

  return (
    <div className="terra-fade pb-24 lg:pb-0">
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
          <h1 className="font-sans text-[26px] font-semibold leading-tight tracking-[-0.01em] text-ink text-balance">
            {property.headline || property.name}
          </h1>
          {property.headline && (
            <div className="mt-0.5 text-[14px] text-muted">{property.name}</div>
          )}
          {property.location && (
            <div className="mt-0.5 text-[14px] text-muted">{areaOf(property.location)}</div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-muted">
            {property.bedrooms != null && <span>{property.bedrooms} bedrooms</span>}
            {property.bathrooms != null && <span>· {property.bathrooms} baths</span>}
            {property.maxGuests != null && <span>· sleeps {property.maxGuests}</span>}
          </div>

          <p className="mt-5 whitespace-pre-wrap text-[15px] leading-relaxed text-ink text-pretty">
            {description}
          </p>

          {property.amenities.length > 0 && (
            <div className="mt-6">
              <h2 className="mb-2 text-[18px] font-bold text-ink">
                What this place offers
              </h2>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {property.amenities.map((a, i) => (
                  <div key={i} className="flex items-center gap-2 text-[14px] text-ink">
                    <span className="text-income" aria-hidden>
                      ✓
                    </span>
                    {a}
                  </div>
                ))}
              </div>
            </div>
          )}

          {property.location && (
            <div className="mt-6">
              <h2 className="mb-2 text-[18px] font-bold text-ink">Where you&apos;ll be</h2>
              {property.lat != null && property.lng != null ? (
                <div className="h-64 overflow-hidden rounded-[16px] border border-line">
                  <PortalMap
                    mode="detail"
                    points={[
                      {
                        id: property.id,
                        lat: property.lat,
                        lng: property.lng,
                        label: priceLabel(property.monthlyRent),
                      },
                    ]}
                  />
                </div>
              ) : (
                <AreaMap area={areaOf(property.location)} name={property.name} />
              )}
              <div className="mt-1.5 text-[12.5px] text-muted">
                Approximate area · exact address shared after booking.
              </div>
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

        {/* right: sticky booking card (scrolls internally if taller than the viewport) */}
        <div ref={bookingRef} className="lg:sticky lg:top-[84px] lg:self-start">
          <div className="card p-5 lg:max-h-[calc(100dvh-108px)] lg:overflow-y-auto">
            {property.monthlyRent != null && (
              <div className="mb-3 text-[18px] font-semibold text-ink">
                {formatMoney(property.monthlyRent)}
                <span className="text-[13px] font-normal text-muted"> / month</span>
              </div>
            )}
            <div ref={calendarRef}>
              <BookingCalendar
                ranges={property.bookedRanges}
                checkIn={checkIn}
                checkOut={checkOut}
                onChange={(ci, co) => {
                  setCheckIn(ci);
                  setCheckOut(co);
                }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between text-[13.5px]">
              <span className="text-muted">
                {checkIn ? formatDate(checkIn) : "Check-in"} →{" "}
                {checkOut ? formatDate(checkOut) : "Check-out"}
              </span>
              {nights > 0 && <span className="text-muted">{nights} nights</span>}
            </div>

            {minStay != null && minStay > 1 && (
              <p
                className="mt-2 text-[12.5px]"
                style={{
                  color:
                    nights > 0 && nights < minStay
                      ? "var(--color-expense)"
                      : "var(--color-muted)",
                }}
              >
                {nights > 0 && nights < minStay
                  ? `Heads up — most stays here are ${minStay}+ nights, so your host may not accept ${nights}.`
                  : `${minStay}-night minimum stay.`}
              </p>
            )}

            {/* Guests stepper */}
            <div className="mt-3 flex items-center justify-between rounded-[12px] border border-line bg-surface-2 px-3.5 py-2 text-[13.5px]">
              <span className="font-medium text-ink">Guests</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setGuests((g) => Math.max(1, g - 1))}
                  disabled={guests <= 1}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-line-strong text-[16px] leading-none text-ink transition-colors hover:bg-hover disabled:opacity-40"
                  aria-label="Fewer guests"
                >
                  −
                </button>
                <span className="w-5 text-center tabular-nums text-ink">{guests}</span>
                <button
                  type="button"
                  onClick={() =>
                    setGuests((g) =>
                      property.maxGuests ? Math.min(property.maxGuests, g + 1) : g + 1,
                    )
                  }
                  disabled={property.maxGuests != null && guests >= property.maxGuests}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-line-strong text-[16px] leading-none text-ink transition-colors hover:bg-hover disabled:opacity-40"
                  aria-label="More guests"
                >
                  +
                </button>
              </div>
            </div>

            {nights > 0 && property.petFee != null && property.petFee > 0 && (
              <div className="mt-3">
                <PetToggle value={hasPet} onChange={setHasPet} fee={property.petFee} />
              </div>
            )}
            {nights > 0 && (
              <div className="mt-3">
                <PriceBreakdown
                  selected={property}
                  checkIn={checkIn}
                  checkOut={checkOut}
                  nights={nights}
                  pet={hasPet}
                  basis={data.rentDaysBasis}
                />
              </div>
            )}

            {!showContact ? (
              <>
                <button
                  onClick={advance}
                  disabled={nights <= 0}
                  className="btn btn-accent mt-4 w-full py-2.5 text-[14px] disabled:opacity-50"
                >
                  {nights > 0 ? "Request to book" : "Select your dates"}
                </button>
                <p className="mt-2 text-center text-[11.5px] text-muted">
                  Your host confirms availability — nothing&apos;s charged now.
                </p>
              </>
            ) : (
              <div ref={contactRef} className="mt-4 border-t border-line pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-ink">Your details</span>
                  <button
                    onClick={() => setShowContact(false)}
                    className="text-[12px] text-muted transition-colors hover:text-ink"
                  >
                    ← Edit dates
                  </button>
                </div>
                <div className="space-y-2.5">
                  <Field label="Name" required>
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
                  <Field label="Phone (optional)">
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={INPUT}
                      placeholder="(555) 555-5555"
                    />
                  </Field>
                  <Field label="Message (optional)">
                    <textarea
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      rows={2}
                      className={`${INPUT} resize-y leading-relaxed`}
                      placeholder="Anything that helps your host…"
                    />
                  </Field>
                </div>
                {error && <p className="mt-3 text-[13px] text-expense">{error}</p>}
                <button
                  onClick={submit}
                  disabled={pending}
                  className="btn btn-accent mt-4 w-full py-2.5 text-[14px] disabled:opacity-50"
                >
                  {pending ? "Sending…" : "Send request"}
                </button>
                <p className="mt-2 text-center text-[11.5px] text-muted">
                  Nothing&apos;s charged now — your host confirms availability.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* mobile sticky CTA */}
      <div
        className="fixed inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-5 py-3 backdrop-blur lg:hidden"
        style={{
          zIndex: "var(--z-sticky)",
          paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))",
        }}
      >
        <div className="min-w-0">
          {nights > 0 && total != null ? (
            <>
              <div className="truncate text-[15px] font-semibold text-ink">
                {formatMoney(total)}
              </div>
              <div className="text-[12px] text-muted">{nights} nights · est.</div>
            </>
          ) : property.monthlyRent != null ? (
            <div className="text-[15px] font-semibold text-ink">
              {formatMoney(property.monthlyRent)}
              <span className="text-[12px] font-normal text-muted"> / mo</span>
            </div>
          ) : (
            <div className="text-[14px] font-semibold text-ink">Request your dates</div>
          )}
        </div>
        <button
          onClick={showContact ? submit : advance}
          disabled={showContact && pending}
          className="btn btn-accent shrink-0 px-5 py-2.5 text-[14px] disabled:opacity-50"
        >
          {showContact
            ? pending
              ? "Sending…"
              : "Send request"
            : nights > 0
              ? "Request to book"
              : "Select dates"}
        </button>
      </div>

      {lightbox != null && property.photos[lightbox] && (
        <Lightbox
          photos={property.photos}
          name={property.name}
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
    <div className="relative">
      <div className="grid h-[clamp(220px,38vw,440px)] grid-cols-1 gap-2 overflow-hidden rounded-[16px] sm:grid-cols-2">
        <button
          onClick={() => onOpen(0)}
          className="relative h-full overflow-hidden border border-line"
          aria-label="Open photos"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[0]} alt={`${name} — photo 1 of ${photos.length}`} className="h-full w-full object-cover" />
        </button>
        {rest.length > 0 && (
          <div className="hidden grid-cols-2 gap-2 sm:grid">
            {rest.map((url, i) => (
              <button
                key={i}
                onClick={() => onOpen(i + 1)}
                className="relative overflow-hidden border border-line"
                aria-label={`Open photo ${i + 2}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`${name} — photo ${i + 2} of ${photos.length}`}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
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
      <button
        onClick={() => onOpen(0)}
        className="btn btn-secondary absolute bottom-3 right-3 px-3 py-1.5 text-[12.5px]"
      >
        Show all {photos.length} photos
      </button>
    </div>
  );
}

function Lightbox({
  photos,
  name,
  index,
  onChange,
  onClose,
}: {
  photos: string[];
  name: string;
  index: number;
  onChange: (i: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => prevFocus?.focus?.();
  }, []);
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowLeft")
      onChange((index - 1 + photos.length) % photos.length);
    else if (e.key === "ArrowRight") onChange((index + 1) % photos.length);
  }
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={`${name} photos`}
      tabIndex={-1}
      onKeyDown={onKey}
      style={{ zIndex: 80 }}
      className="fixed inset-0 flex items-center justify-center bg-ink/90 p-4 outline-none"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute right-4 top-4 text-[22px] text-white/80 hover:text-white"
        aria-label="Close photos"
      >
        ✕
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onChange((index - 1 + photos.length) % photos.length);
        }}
        className="absolute left-3 text-[30px] text-white/70 hover:text-white"
        aria-label="Previous photo"
      >
        ‹
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photos[index]}
        alt={`${name} — photo ${index + 1} of ${photos.length}`}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88vh] max-w-[92vw] rounded-[10px] object-contain"
      />
      <button
        onClick={(e) => {
          e.stopPropagation();
          onChange((index + 1) % photos.length);
        }}
        className="absolute right-3 text-[30px] text-white/70 hover:text-white"
        aria-label="Next photo"
      >
        ›
      </button>
      <span className="absolute bottom-4 text-[12px] text-white/70">
        {index + 1} / {photos.length}
      </span>
    </div>
  );
}

function AreaMap({ area, name }: { area: string; name: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative overflow-hidden rounded-[14px] border border-line">
      {!loaded && <div className="skeleton absolute inset-0" aria-hidden />}
      <iframe
        title={`Approximate area of ${name}`}
        src={`https://www.google.com/maps?q=${encodeURIComponent(area)}&z=12&output=embed`}
        onLoad={() => setLoaded(true)}
        className="h-64 w-full"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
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
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2.5 px-6 py-4">
          <span
            className="flex h-6 w-6 items-center justify-center rounded-full text-[13px] font-bold text-white"
            style={{ background: "var(--color-accent)" }}
            aria-hidden
          >
            {(company[0] || "•").toUpperCase()}
          </span>
          <span className="text-[17px] font-bold tracking-[-0.02em] text-ink">
            {company}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}

/* ---------- helpers ---------- */

// City/area from a freeform address — drop the leading street segment so the map
// and labels show the neighborhood, not the exact pin.
function areaOf(address: string): string {
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return address.trim();
  return parts.slice(1).join(", ");
}

// Quote with the same engine the reservation is priced by (whole calendar
// months, then one prorated remainder) so the guest is shown what they'll
// actually be billed. This used to prorate every night at /30.44, which
// under-quoted any stay shorter than a full month.
function estimateTotal(
  p: PortalProperty,
  checkIn: string,
  checkOut: string,
  pet: boolean,
  basis: number,
): number | null {
  if (p.monthlyRent == null || !checkIn || !checkOut) return null;
  if (nightsBetween(checkIn, checkOut) <= 0) return null;
  return computeReservationTotal(
    {
      monthly_rent: p.monthlyRent,
      check_in: checkIn,
      check_out: checkOut,
      cleaning_fee: p.cleaningFee,
      pet_fee: pet ? p.petFee : 0,
    },
    basis,
  );
}

// One-line blurb when the host hasn't generated a description yet.
function fallbackBlurb(p: PortalProperty): string {
  const bits: string[] = [];
  if (p.bedrooms != null) bits.push(`${p.bedrooms}-bedroom`);
  const where = p.location ? ` in ${areaOf(p.location)}` : "";
  const lead = `Furnished ${bits.join(" ")} rental${where}`.replace(/\s+/g, " ").trim();
  const sleeps = p.maxGuests != null ? `, sleeps ${p.maxGuests}` : "";
  return `${lead}${sleeps}. Move-in ready with all utilities included — pick your dates and send a request, and your host will confirm.`;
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
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted">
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
              aria-label={ds}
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
  checkIn,
  checkOut,
  nights,
  pet,
  basis,
}: {
  selected: PortalProperty | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  pet: boolean;
  basis: number;
}) {
  if (!selected || nights <= 0 || !checkIn || !checkOut) return null;
  if (selected.monthlyRent == null) {
    return (
      <div className="rounded-[12px] border border-line bg-surface-2 p-3 text-[13px] text-muted">
        Your host will share the total for these dates.
      </div>
    );
  }
  // Rent is billed as whole months plus one prorated remainder, so show it that
  // way rather than as a nightly figure the guest will never see on an invoice.
  const plan = buildMonthlyPlan(selected.monthlyRent, checkIn, checkOut, basis);
  const cleaning = selected.cleaningFee ?? 0;
  const petFee = pet ? (selected.petFee ?? 0) : 0;
  const total = Math.round((plan.rentTotal + cleaning + petFee) * 100) / 100;
  const monthLabel = `${plan.fullMonths} ${plan.fullMonths === 1 ? "month" : "months"}`;
  return (
    <div className="rounded-[12px] border border-line bg-surface-2 p-3 text-[13.5px]">
      <Line
        label={`Rent · ${monthLabel}`}
        value={formatMoney(Math.round(plan.fullMonths * selected.monthlyRent * 100) / 100)}
      />
      {plan.finalProrated > 0 && (
        <Line
          label={`Rent · ${plan.remainderDays} extra ${plan.remainderDays === 1 ? "night" : "nights"}`}
          value={formatMoney(plan.finalProrated)}
        />
      )}
      {cleaning > 0 && <Line label="Cleaning fee" value={formatMoney(cleaning)} />}
      {petFee > 0 && <Line label="Pet fee" value={formatMoney(petFee)} />}
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <span className="font-semibold text-ink">Estimated total</span>
        <span className="font-semibold tabular-nums text-ink">{formatMoney(total)}</span>
      </div>
      {plan.fullMonths === 1 && nights < 28 && (
        <p className="mt-2 text-[12px] text-muted">
          Stays under a month are billed as one full month.
        </p>
      )}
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
        <div className="text-[12px] text-muted">A {formatMoney(fee)} pet fee applies.</div>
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

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-muted">
        {label}
        {required && <span className="text-accent"> *</span>}
      </span>
      {children}
    </label>
  );
}
