-- Approximate map coordinates for the guest portal's listings+map browse view.
-- These are AREA-level (city/neighborhood) coordinates with a small deterministic
-- jitter applied at render time — never the exact street pin (the exact address is
-- only shared after a booking is confirmed). Populated lazily by getPortalData the
-- first time a property is shown, then persisted here so it's a one-time geocode.

alter table properties
  add column if not exists latitude  double precision,
  add column if not exists longitude double precision;

-- Refresh PostgREST's schema cache so the new columns are immediately usable.
notify pgrst, 'reload schema';
