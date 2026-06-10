-- Modernova V1 schema. Idempotent: safe to run multiple times and safe for the
-- Supabase GitHub integration to (re)apply. Single-user app: RLS is left
-- disabled and all access goes through server-side code with the service-role
-- key.

create extension if not exists pgcrypto;

-- ---------- enums (guarded so re-runs don't error) ----------
do $$ begin
  create type entity as enum ('Auto Nova', 'Novus Holdings');
exception when duplicate_object then null; end $$;

do $$ begin
  create type strategy as enum ('STR', 'MTR', 'LTR');
exception when duplicate_object then null; end $$;

do $$ begin
  create type property_status as enum ('Active', 'Inactive', 'Renovation');
exception when duplicate_object then null; end $$;

do $$ begin
  create type txn_type as enum ('Spend', 'Receive');
exception when duplicate_object then null; end $$;

do $$ begin
  create type schedule_e_category as enum (
    'Advertising',
    'Auto & Travel',
    'Cleaning & Maintenance',
    'Commissions',
    'Insurance',
    'Legal & Professional',
    'Management Fees',
    'Mortgage Interest',
    'Repairs',
    'Supplies',
    'Taxes',
    'Utilities',
    'Software & Subscriptions',
    'Income',
    'Transfer',
    'Other'
  );
exception when duplicate_object then null; end $$;

-- ---------- updated_at trigger ----------
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ---------- properties ----------
create table if not exists properties (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  address         text,
  entity          entity not null,
  strategy        strategy not null default 'MTR',
  status          property_status not null default 'Active',
  wifi_network    text,
  wifi_password   text,
  lockbox_code    text,
  air_filter_size text,
  monthly_rent    numeric(12, 2),
  mortgage_payment numeric(12, 2),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

drop trigger if exists properties_set_updated_at on properties;
create trigger properties_set_updated_at
  before update on properties
  for each row execute function set_updated_at();

-- ---------- transactions ----------
create table if not exists transactions (
  id               uuid primary key default gen_random_uuid(),
  date             date not null,
  payee            text not null,
  amount           numeric(12, 2) not null,
  transaction_type txn_type not null,
  reference        text,
  category         schedule_e_category not null default 'Other',
  property_id      uuid references properties (id) on delete set null,
  entity           entity,
  balance          numeric(12, 2),
  source           text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

drop trigger if exists transactions_set_updated_at on transactions;
create trigger transactions_set_updated_at
  before update on transactions
  for each row execute function set_updated_at();

create index if not exists transactions_dedup_idx
  on transactions (date, payee, amount);
create index if not exists transactions_property_idx on transactions (property_id);
create index if not exists transactions_date_idx on transactions (date);

-- Refresh PostgREST's schema cache so the new tables are queryable immediately
-- (avoids the PGRST205 "not in schema cache" lag right after DDL).
notify pgrst, 'reload schema';
