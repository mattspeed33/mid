-- Lease feature: a reusable per-owner lease template, and per-reservation
-- generated leases the guest e-signs at a public /lease/<token> page.

create table if not exists lease_templates (
  owner_id   text primary key,
  body       text not null,
  updated_at timestamptz not null default now()
);

drop trigger if exists lease_templates_set_updated_at on lease_templates;
create trigger lease_templates_set_updated_at
  before update on lease_templates
  for each row execute function set_updated_at();

create table if not exists leases (
  id             uuid primary key default gen_random_uuid(),
  owner_id       text not null,
  reservation_id uuid not null references reservations(id) on delete cascade,
  token          text not null unique,        -- public access key for /lease/<token>
  body           text not null,               -- merged snapshot — exactly what was signed
  status         text not null default 'draft', -- draft | sent | signed | void
  signer_name    text,
  signed_at      timestamptz,
  signed_ip      text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists leases_owner_reservation_idx
  on leases (owner_id, reservation_id);
create index if not exists leases_token_idx on leases (token);

drop trigger if exists leases_set_updated_at on leases;
create trigger leases_set_updated_at
  before update on leases
  for each row execute function set_updated_at();

notify pgrst, 'reload schema';
