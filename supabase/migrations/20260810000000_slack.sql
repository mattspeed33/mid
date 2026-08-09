-- Slack integration: one workspace connection per owner, plus a record of which
-- Slack message represents which app record.
--
-- Mirrors gmail_connections (20260625000000_gmail.sql): owner_id primary key,
-- the secret encrypted at rest with TOKEN_ENC_KEY, and its own table rather than
-- columns on settings. Settings is read with select("*") and handed whole to a
-- client component, so a bot token living there would be shipped to the browser.
--
-- team_id carries a unique index because it is the *inbound* tenant key: a Slack
-- button click arrives with no session, and team_id is the only owner-identifying
-- field Slack signs. Everything downstream re-scopes by the owner_id resolved
-- here, never by an id taken from the button payload.
create table if not exists slack_connections (
  owner_id text primary key,
  team_id text not null,
  team_name text,
  -- enc:v1: via encryptSecret(). Bot tokens (xoxb-) do not expire unless the
  -- workspace enables token rotation, so there is no refresh path to keep.
  bot_token text not null,
  bot_user_id text,
  app_id text,
  authed_user_id text,          -- the Slack user who installed it
  -- The single channel notifications post to, captured from the channel picker
  -- Slack shows during consent (the incoming-webhook scope).
  channel_id text not null,
  channel_name text,
  scopes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists slack_connections_team_idx
  on slack_connections (team_id);

drop trigger if exists slack_connections_set_updated_at on slack_connections;
create trigger slack_connections_set_updated_at
  before update on slack_connections
  for each row execute function set_updated_at();

-- Which Slack message is showing which record, so a card can be rewritten when
-- the record is decided somewhere else (approved in the app, say). Without this
-- a stale card keeps offering buttons for a request that is already answered —
-- pressing one is harmless (the status guards reject it) but it reads as broken.
--
-- Unique on (owner, kind, record) so re-posting replaces rather than accumulates.
create table if not exists slack_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  kind text not null,           -- 'booking_request' | 'lead' | 'reservation' | 'controls'
  record_id text not null,
  channel_id text not null,
  message_ts text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists slack_messages_record_idx
  on slack_messages (owner_id, kind, record_id);
create index if not exists slack_messages_owner_idx on slack_messages (owner_id);

notify pgrst, 'reload schema';
