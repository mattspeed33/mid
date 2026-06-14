-- Autonomous FF conversation engine: the AI carries the whole Furnished Finder
-- thread for the operator. Adds per-lead message storage, an attention flag for
-- the few moments a human is needed, and the operator knowledge base the AI
-- answers + negotiates from.

-- The FF conversation thread, turn by turn. Shown in the pipeline. Outbound turns
-- with posted_at = null are queued for the browser agent to post on FF.
create table if not exists lead_messages (
  id          uuid primary key default gen_random_uuid(),
  owner_id    text not null,
  lead_id     uuid not null references leads(id) on delete cascade,
  direction   text not null,                       -- 'in' (tenant) | 'out' (us/AI)
  channel     text not null default 'furnished_finder',
  body        text not null,
  ai_generated boolean not null default true,
  posted_at   timestamptz,                         -- null = queued for the agent
  created_at  timestamptz not null default now()
);

create index if not exists lead_messages_lead_idx on lead_messages (lead_id, created_at);
create index if not exists lead_messages_outbox_idx
  on lead_messages (owner_id, posted_at) where direction = 'out';

-- Lead: conversation/attention state.
alter table leads add column if not exists needs_attention boolean not null default false;
alter table leads add column if not exists attention_reason text;
alter table leads add column if not exists last_ai_action text;   -- sent | shared_portal | proposed_booking | escalated
alter table leads add column if not exists asked_discount numeric;

-- Settings: the operator knowledge base the AI answers + negotiates from.
alter table settings add column if not exists max_discount_pct numeric;   -- e.g. 10 = up to 10% off
alter table settings add column if not exists min_stay_nights  int;
alter table settings add column if not exists kb_persona text;            -- voice/persona for the bot
alter table settings add column if not exists kb_policies text;           -- pets, smoking, parking, etc. (free text)
alter table settings add column if not exists kb_faqs jsonb;              -- [{q,a}]
alter table settings add column if not exists direct_phone text;
alter table settings add column if not exists direct_email text;

-- Property: an explicit monthly floor the AI must never go below. When null, the
-- engine derives it from monthly_rent * (1 - max_discount_pct).
alter table properties add column if not exists floor_price numeric;

notify pgrst, 'reload schema';
