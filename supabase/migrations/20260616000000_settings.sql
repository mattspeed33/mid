-- Modernova: app settings. A singleton settings row holds business identity,
-- pricing defaults, and accounting/AI preferences; entity_prefs holds the
-- display name + color for each LLC (the entity enum keys stay fixed).
-- Idempotent; safe to re-run.

-- ---------- settings (single row) ----------
create table if not exists settings (
  id                     boolean primary key default true check (id),
  company_name           text not null default 'Modernova',
  company_subtitle       text not null default 'Property management',
  -- pricing defaults
  rent_days_basis        numeric(4, 1) not null default 30.5,
  default_cleaning_fee   numeric(10, 2),
  default_pet_fee        numeric(10, 2),
  default_check_in_time  text,
  default_check_out_time text,
  -- accounting / AI
  auto_categorize        boolean not null default true,
  default_category       schedule_e_category not null default 'Other',
  default_entity         entity,
  fiscal_year_start_month int not null default 1,
  updated_at             timestamptz not null default now()
);

insert into settings (id) values (true) on conflict (id) do nothing;

drop trigger if exists settings_set_updated_at on settings;
create trigger settings_set_updated_at
  before update on settings
  for each row execute function set_updated_at();

-- ---------- entity_prefs (display name + color per LLC) ----------
create table if not exists entity_prefs (
  entity       entity primary key,
  display_name text,
  color        text,
  updated_at   timestamptz not null default now()
);

drop trigger if exists entity_prefs_set_updated_at on entity_prefs;
create trigger entity_prefs_set_updated_at
  before update on entity_prefs
  for each row execute function set_updated_at();

-- Seed both entities with their current display names + token colors.
insert into entity_prefs (entity, display_name, color) values
  ('Auto Nova', 'Auto Nova', 'oklch(0.55 0.13 285)'),
  ('Novus Holdings', 'Novus Holdings', 'oklch(0.56 0.11 215)')
on conflict (entity) do nothing;

-- Refresh PostgREST's schema cache so the new tables are queryable immediately.
notify pgrst, 'reload schema';
