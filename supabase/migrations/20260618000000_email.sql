-- Modernova: guest email — Phase E1 (outbound + manual send). Adds a guest
-- email address, per-thread reply token (for future inbound routing), sender
-- settings, and an outbound send log. Idempotent.

-- guest email on reservations
alter table reservations
  add column if not exists guest_email text;

-- guest email + reply token on threads (token routes inbound replies later)
alter table message_threads
  add column if not exists guest_email text,
  add column if not exists reply_token text;

create unique index if not exists message_threads_reply_token_idx
  on message_threads (reply_token)
  where reply_token is not null;

-- sender identity in settings
alter table settings
  add column if not exists from_name      text,
  add column if not exists from_email     text,
  add column if not exists reply_to        text,
  add column if not exists inbound_domain text;

-- outbound (and later inbound) send log
create table if not exists email_sends (
  id            uuid primary key default gen_random_uuid(),
  reservation_id uuid references reservations (id) on delete set null,
  thread_id     uuid references message_threads (id) on delete set null,
  automation_id uuid,                       -- set in Phase E3; null for manual
  template_id   uuid,                        -- set in Phase E2
  to_email      text not null,
  subject       text,
  body          text,
  status        text not null default 'sent', -- 'sent' | 'failed'
  provider_id   text,                         -- Resend message id
  error         text,
  created_at    timestamptz not null default now()
);

create index if not exists email_sends_thread_idx on email_sends (thread_id);
create index if not exists email_sends_reservation_idx on email_sends (reservation_id);

-- Refresh PostgREST's schema cache so the new columns/tables are queryable now.
notify pgrst, 'reload schema';
