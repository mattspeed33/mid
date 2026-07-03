-- Tracks the cleaning/turnover event between one guest's checkout and the
-- next guest's check-in. One row per departing reservation, keyed by
-- reservation_id so date changes (extensions, iCal re-sync) don't orphan it.
create table if not exists turnovers (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  reservation_id uuid not null references reservations(id) on delete cascade,
  property_id uuid not null references properties(id) on delete cascade,
  status text not null default 'needed' check (status in ('needed','scheduled','done','skipped')),
  scheduled_at timestamptz,
  cleaner_name text,
  cleaner_phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reservation_id)
);

create index if not exists turnovers_owner_property_idx on turnovers (owner_id, property_id);

drop trigger if exists turnovers_set_updated_at on turnovers;
create trigger turnovers_set_updated_at
  before update on turnovers
  for each row execute function set_updated_at();

notify pgrst, 'reload schema';
