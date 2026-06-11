-- Modernova: guest inbox — a manual conversation log per guest, optionally tied
-- to a reservation. (No live channel sync yet; messages are logged by the
-- operator.) Idempotent.

do $$ begin
  create type message_direction as enum ('received', 'sent', 'note');
exception when duplicate_object then null; end $$;

-- ---------- message_threads ----------
create table if not exists message_threads (
  id              uuid primary key default gen_random_uuid(),
  guest_name      text,
  property_id     uuid references properties (id) on delete set null,
  reservation_id  uuid references reservations (id) on delete set null,
  channel         platform not null default 'Other',
  archived        boolean not null default false,
  last_message_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

drop trigger if exists message_threads_set_updated_at on message_threads;
create trigger message_threads_set_updated_at
  before update on message_threads
  for each row execute function set_updated_at();

create index if not exists message_threads_recent_idx
  on message_threads (archived, last_message_at desc nulls last);

-- ---------- messages ----------
create table if not exists messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references message_threads (id) on delete cascade,
  direction  message_direction not null default 'note',
  body       text not null,
  sent_at    timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists messages_thread_idx on messages (thread_id, sent_at);

-- Refresh PostgREST's schema cache so the new tables are queryable immediately.
notify pgrst, 'reload schema';
