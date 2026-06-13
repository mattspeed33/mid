-- Tier 1 "Connect Gmail": per-owner Gmail OAuth connection. When present, the
-- owner's mail sends from their real Gmail address and replies are pulled in via
-- the Gmail API (matched by gmail_thread_id). refresh_token is encrypted at rest
-- (AES-256-GCM) when TOKEN_ENC_KEY is set. One connection per owner for v1.

create table if not exists gmail_connections (
  owner_id      text primary key,
  email         text not null,
  access_token  text,
  refresh_token text not null,
  expiry        timestamptz,
  scopes        text,
  history_id    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

drop trigger if exists gmail_connections_set_updated_at on gmail_connections;
create trigger gmail_connections_set_updated_at
  before update on gmail_connections
  for each row execute function set_updated_at();

-- Correlate sent mail + inbound replies to a conversation by Gmail thread id.
alter table message_threads
  add column if not exists gmail_thread_id text;

create index if not exists message_threads_gmail_thread_idx
  on message_threads (gmail_thread_id)
  where gmail_thread_id is not null;

notify pgrst, 'reload schema';
