-- Modernova V2: reservations, iCal feeds, and reservation<->transaction
-- reconciliation. Idempotent (guarded enums, IF NOT EXISTS) so it's safe to
-- run multiple times and for the GitHub integration to re-apply.

-- ---------- enums ----------
do $$ begin
  create type platform as enum ('Airbnb', 'Furnished Finder', 'VRBO', 'Direct', 'Other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type reservation_status as enum
    ('Inquiry', 'Confirmed', 'Active', 'Completed', 'Cancelled');
exception when duplicate_object then null; end $$;

-- ---------- ical_feeds ----------
-- One row per (property, platform) iCal export URL.
create table if not exists ical_feeds (
  id             uuid primary key default gen_random_uuid(),
  property_id    uuid not null references properties (id) on delete cascade,
  platform       platform not null,
  url            text not null,
  last_synced_at timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists ical_feeds_property_idx on ical_feeds (property_id);

-- ---------- reservations ----------
create table if not exists reservations (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references properties (id) on delete cascade,
  platform     platform not null default 'Direct',
  guest_name   text,
  check_in     date not null,
  check_out    date not null,
  status       reservation_status not null default 'Confirmed',
  total_rent   numeric(12, 2),
  notes        text,
  -- iCal provenance: external_uid is the ICS UID; feed_id ties back to the
  -- source feed. Both null for manually-created reservations.
  external_uid text,
  feed_id      uuid references ical_feeds (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

drop trigger if exists reservations_set_updated_at on reservations;
create trigger reservations_set_updated_at
  before update on reservations
  for each row execute function set_updated_at();

-- Dedup / upsert key for iCal sync: a given external UID is unique per property.
create unique index if not exists reservations_property_uid_idx
  on reservations (property_id, external_uid)
  where external_uid is not null;

create index if not exists reservations_property_idx on reservations (property_id);
create index if not exists reservations_dates_idx on reservations (check_in, check_out);
create index if not exists reservations_status_idx on reservations (status);

-- ---------- reconciliation link ----------
-- A payout transaction can be matched to the reservation it paid for.
alter table transactions
  add column if not exists reservation_id uuid references reservations (id) on delete set null;

create index if not exists transactions_reservation_idx on transactions (reservation_id);

-- Refresh PostgREST's schema cache so the new tables/columns are queryable now.
notify pgrst, 'reload schema';
