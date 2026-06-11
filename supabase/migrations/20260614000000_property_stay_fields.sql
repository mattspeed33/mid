-- Modernova: Hospitable-style stay & turnover fields on the property record —
-- the guest-facing / operations basics an STR manager expects. Idempotent
-- (ADD COLUMN IF NOT EXISTS); safe to re-run.

alter table properties
  add column if not exists check_in_time  text,
  add column if not exists check_out_time text,
  add column if not exists max_guests     integer,
  add column if not exists bedrooms       numeric(4, 1),
  add column if not exists bathrooms      numeric(4, 1),
  add column if not exists cleaning_fee   numeric(10, 2),
  add column if not exists cleaner_name   text,
  add column if not exists cleaner_phone  text,
  add column if not exists parking_notes  text,
  add column if not exists trash_day      text,
  add column if not exists house_rules    text;

-- Refresh PostgREST's schema cache so the new columns are queryable immediately.
notify pgrst, 'reload schema';
