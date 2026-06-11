-- Modernova: reservation pricing derived from the property's monthly rent,
-- prorated on a 30.5-day month. At booking, a reservation snapshots the
-- property's monthly rent + cleaning fee + pet fee so later property edits don't
-- rewrite past bookings. total_rent = nights × (monthly_rent / 30.5) +
-- cleaning_fee + pet_fee, kept in sync unless the user overrides the total
-- (rent_is_custom). Idempotent.

-- Per-property default pet fee (cleaning_fee already exists).
alter table properties
  add column if not exists pet_fee numeric(10, 2);

-- Per-reservation snapshots + override flag (total_rent already exists).
alter table reservations
  add column if not exists monthly_rent   numeric(12, 2),
  add column if not exists cleaning_fee   numeric(10, 2),
  add column if not exists pet_fee        numeric(10, 2),
  add column if not exists rent_is_custom boolean not null default false;

-- Refresh PostgREST's schema cache so the new columns are queryable immediately.
notify pgrst, 'reload schema';
