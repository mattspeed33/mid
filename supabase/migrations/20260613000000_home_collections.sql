-- Modernova: operational "home" collections — the property's house-manual data
-- imported from Notion (utilities, appliances, paint colors, flooring). Each is a
-- child table of properties, surfaced as an inline-editable related list on the
-- record's Home tab. Idempotent (guarded enums, IF NOT EXISTS) so it's safe to
-- re-run and for the GitHub integration to re-apply.

-- ---------- enums ----------
do $$ begin
  create type utility_type as enum
    ('Water', 'Electric', 'Gas', 'Sewer', 'Trash', 'Internet',
     'Pest Control', 'Lawn', 'HOA', 'Other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type appliance_category as enum
    ('Refrigerator', 'Range/Oven', 'Dishwasher', 'Microwave', 'Washer',
     'Dryer', 'HVAC', 'Water heater', 'Other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type paint_finish as enum
    ('Flat/Matte', 'Eggshell', 'Satin', 'Semi-gloss', 'Gloss');
exception when duplicate_object then null; end $$;

do $$ begin
  create type flooring_type as enum
    ('Hardwood', 'LVP', 'Laminate', 'Tile', 'Carpet', 'Vinyl',
     'Concrete', 'Other');
exception when duplicate_object then null; end $$;

-- ---------- utilities ----------
create table if not exists utilities (
  id             uuid primary key default gen_random_uuid(),
  property_id    uuid not null references properties (id) on delete cascade,
  type           utility_type not null default 'Other',
  provider       text,
  account_number text,
  phone          text,
  login_url      text,
  autopay        boolean not null default false,
  monthly_cost   numeric(10, 2),
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------- appliances ----------
create table if not exists appliances (
  id             uuid primary key default gen_random_uuid(),
  property_id    uuid not null references properties (id) on delete cascade,
  category       appliance_category not null default 'Other',
  name           text,
  brand          text,
  model          text,
  serial         text,
  purchase_date  date,
  warranty_until date,
  filter_size    text,
  manual_url     text,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------- paint_colors ----------
create table if not exists paint_colors (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties (id) on delete cascade,
  area        text,
  brand       text,
  color_name  text,
  color_code  text,
  finish      paint_finish,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- flooring ----------
create table if not exists flooring (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties (id) on delete cascade,
  area        text,
  type        flooring_type,
  brand       text,
  color_style text,
  vendor      text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- updated_at triggers ----------
drop trigger if exists utilities_set_updated_at on utilities;
create trigger utilities_set_updated_at
  before update on utilities
  for each row execute function set_updated_at();

drop trigger if exists appliances_set_updated_at on appliances;
create trigger appliances_set_updated_at
  before update on appliances
  for each row execute function set_updated_at();

drop trigger if exists paint_colors_set_updated_at on paint_colors;
create trigger paint_colors_set_updated_at
  before update on paint_colors
  for each row execute function set_updated_at();

drop trigger if exists flooring_set_updated_at on flooring;
create trigger flooring_set_updated_at
  before update on flooring
  for each row execute function set_updated_at();

-- ---------- indexes (scoped reads by property) ----------
create index if not exists utilities_property_idx on utilities (property_id);
create index if not exists appliances_property_idx on appliances (property_id);
create index if not exists paint_colors_property_idx on paint_colors (property_id);
create index if not exists flooring_property_idx on flooring (property_id);

-- Refresh PostgREST's schema cache so the new tables are queryable immediately.
notify pgrst, 'reload schema';
