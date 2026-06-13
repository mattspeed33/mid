-- Notification state for the sidebar Inbox badge and the dashboard
-- failed-payment alert.

-- Inbox: a thread is "unread" once a guest reply lands; cleared when opened.
alter table message_threads
  add column if not exists unread boolean not null default false;

-- Unread-count lookups for the sidebar badge (owner-scoped, active threads).
create index if not exists message_threads_unread_idx
  on message_threads (owner_id)
  where unread and not archived;

-- Reservations: payment lifecycle, driven by the Stripe webhook
-- ('none' | 'paid' | 'failed'). 'failed' surfaces on the dashboard alert.
alter table reservations
  add column if not exists payment_status text not null default 'none';
