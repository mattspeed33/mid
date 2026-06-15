-- Per-owner Furnished Finder connection for the always-on, multi-tenant agent.
-- The landlord logs into FF once through a Browserbase live view; we persist the
-- Browserbase CONTEXT id (an opaque handle usable only with our server API key —
-- never FF credentials). The central worker attaches to each owner's context to
-- import the inbox and post replies. Mirrors gmail_connections.

create table if not exists ff_connections (
  owner_id       text primary key,
  provider       text not null default 'browserbase',
  context_id      text,
  live_session_id text,           -- transient: the in-progress live-view login session
  status          text not null default 'disconnected', -- connected | expired | error | disconnected
  ff_user_label   text,           -- FF account email/name, for display
  last_synced_at timestamptz,
  last_error     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists ff_connections_status_idx on ff_connections (status);

drop trigger if exists ff_connections_set_updated_at on ff_connections;
create trigger ff_connections_set_updated_at
  before update on ff_connections
  for each row execute function set_updated_at();

notify pgrst, 'reload schema';
