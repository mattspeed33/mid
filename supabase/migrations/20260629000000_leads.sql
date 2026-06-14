-- Pipeline / AI GTM CRM: leads are the spine of the product. Each FF (or other)
-- inquiry becomes a lead that flows through stages from 'new' to 'active' as the
-- AI enriches, scores, drafts a first response, and the tenant moves through the
-- portal. Session-less ingest (the FF browser agent) and the public portal stamp
-- owner_id explicitly, like the lease/reply token paths.

-- Pipeline stages, in display order. Phase 1 drives new → contacted →
-- portal_opened; later stages are columns leads can be moved into.
do $$
begin
  if not exists (select 1 from pg_type where typname = 'lead_stage') then
    create type lead_stage as enum (
      'new', 'contacted', 'portal_opened', 'screening',
      'lease_sent', 'signed', 'active', 'renewal', 'lost'
    );
  end if;
end $$;

create table if not exists leads (
  id               uuid primary key default gen_random_uuid(),
  owner_id         text not null,
  stage            lead_stage not null default 'new',
  source           platform not null default 'Furnished Finder',

  -- inquiry
  guest_name       text,
  guest_email      text,
  guest_phone      text,
  inquiry_message  text,
  desired_check_in  date,
  desired_check_out date,
  property_id      uuid references properties(id) on delete set null,

  -- AI enrichment
  profession       text,
  employer         text,                          -- e.g. the hospital
  profile_summary  text,
  enrichment       jsonb,
  enriched_at      timestamptz,

  -- AI scoring
  score            int,                           -- 0–100
  score_tier       text,                          -- 'A' | 'B' | 'C'
  score_reasons    jsonb,
  scored_at        timestamptz,

  -- AI first response
  draft_subject    text,
  draft_body       text,
  draft_status     text not null default 'none',  -- none | drafted | approved | sent
  drafted_at       timestamptz,
  sent_at          timestamptz,
  ff_reply_posted_at timestamptz,                 -- the browser agent posted it back on FF

  -- portal (token-scoped, like leases)
  portal_token     text unique,
  portal_opened_at timestamptz,

  -- linkage / raw capture
  reservation_id   uuid references reservations(id) on delete set null,
  external_id      text,                          -- FF message id, for dedup
  raw_email        text,
  needs_review     boolean not null default false,

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);

create index if not exists leads_owner_stage_idx on leads (owner_id, stage);
create unique index if not exists leads_owner_external_idx
  on leads (owner_id, external_id) where external_id is not null;
create index if not exists leads_portal_token_idx on leads (portal_token)
  where portal_token is not null;
create index if not exists leads_owner_activity_idx
  on leads (owner_id, last_activity_at desc);

drop trigger if exists leads_set_updated_at on leads;
create trigger leads_set_updated_at
  before update on leads
  for each row execute function set_updated_at();

-- AI & pipeline settings (operator voice + autonomy level for the first response).
alter table settings add column if not exists lead_autonomy   text not null default 'review';
alter table settings add column if not exists ai_voice_sample text;
alter table settings add column if not exists ai_signoff      text;

-- Per-owner forwarding address for FF email capture: operators auto-forward
-- Furnished Finder notification emails to leads+<token>@<inbound_domain>, and the
-- resend-inbound webhook maps the token back to the owner. Distinct from the
-- replies+<token> reply-routing tokens on message_threads.
alter table settings add column if not exists lead_ingest_token text;
create unique index if not exists settings_lead_ingest_idx
  on settings (lead_ingest_token) where lead_ingest_token is not null;

notify pgrst, 'reload schema';
