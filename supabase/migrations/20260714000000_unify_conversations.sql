-- Unify the two conversation systems onto the lead spine. Historically the app had
-- two disconnected message stores: the pipeline's leads + lead_messages (the AI
-- engine) and the inbox's message_threads + messages (the manual email client). The
-- same guest could exist in both, with two histories and two composers. From here
-- the LEAD is the single conversation: the pipeline is the "move deals" lens and the
-- inbox is the "reply now" triage lens over the same data.
--
-- This migration is ADDITIVE (columns + indexes) and BACKFILLS each message_thread
-- into a lead. It does NOT drop the old tables — that happens later, after a soak,
-- in 20260716000000_drop_message_threads.sql. The migrated_* columns make the
-- backfill idempotent (safe to re-run) and reversible (delete the migrated rows).

-- ---------- new columns on leads (conversation surface) ----------
alter table leads
  add column if not exists unread             boolean not null default false,
  add column if not exists subject            text,
  add column if not exists migrated_thread_id uuid;

-- ---------- new columns on lead_messages (absorb the inbox message shape) ----------
-- kind distinguishes a real message from an internal note (the old 'note' direction,
-- which had no equivalent here). gmail_message_id dedups Gmail-synced messages.
alter table lead_messages
  add column if not exists kind                text not null default 'message',
  add column if not exists gmail_message_id    text,
  add column if not exists migrated_message_id uuid;

-- ---------- email_sends: repoint the audit log from threads to leads ----------
alter table email_sends
  add column if not exists lead_id uuid references leads (id) on delete set null;

-- ---------- indexes ----------
-- Sidebar unread badge.
create index if not exists leads_unread_idx on leads (owner_id)
  where unread and not archived;
-- Inbox triage sort: unread first, then most-recent activity.
create index if not exists leads_inbox_idx
  on leads (owner_id, unread desc, last_activity_at desc) where not archived;
-- Idempotency / provenance for the backfill.
create unique index if not exists leads_migrated_thread_idx
  on leads (migrated_thread_id) where migrated_thread_id is not null;
create unique index if not exists lead_messages_migrated_idx
  on lead_messages (migrated_message_id) where migrated_message_id is not null;
create index if not exists email_sends_lead_idx on email_sends (lead_id);

-- ---------- backfill: one lead per message_thread ----------
-- Booked-guest threads (reservation linked) land as 'active'; the rest as
-- 'contacted' (a real human conversation exists, so not 'new'). auto_engage is
-- false everywhere — these were operator-run, and the AI must not suddenly start
-- auto-replying to them. channel (platform enum) maps 1:1 onto leads.source.
insert into leads (
  owner_id, stage, source, guest_name, guest_email,
  property_id, reservation_id, subject, reply_token, gmail_thread_id,
  archived, unread, last_activity_at, auto_engage, migrated_thread_id, created_at
)
select
  t.owner_id,
  (case when t.reservation_id is not null then 'active' else 'contacted' end)::lead_stage,
  t.channel,
  t.guest_name,
  t.guest_email,
  t.property_id,
  t.reservation_id,
  t.subject,
  -- Keep the thread's reply token so existing replies+<token> addresses keep routing.
  -- Null it in the astronomically-rare case it already exists on a lead, so the
  -- unique index can't abort the whole backfill over one collision.
  (case when exists (select 1 from leads l2 where l2.reply_token = t.reply_token)
        then null else t.reply_token end),
  t.gmail_thread_id,
  coalesce(t.archived, false),
  coalesce(t.unread, false),
  coalesce(t.last_message_at, t.created_at),
  false,
  t.id,
  t.created_at
from message_threads t
where not exists (
  select 1 from leads l where l.migrated_thread_id = t.id
);

-- ---------- backfill: copy messages into lead_messages ----------
-- 'received' → inbound; 'sent'/'note' → outbound. 'note' is preserved via kind.
-- Migrated messages were operator-authored (ai_generated = false); timestamps,
-- Gmail ids, and channel are carried over.
insert into lead_messages (
  owner_id, lead_id, direction, kind, channel, body,
  ai_generated, posted_at, gmail_message_id, migrated_message_id, created_at
)
select
  m.owner_id,
  l.id,
  (case m.direction when 'received' then 'in' else 'out' end),
  (case m.direction when 'note' then 'note' else 'message' end),
  lower(replace(t.channel::text, ' ', '_')),
  m.body,
  false,
  m.sent_at,
  m.gmail_message_id,
  m.id,
  m.created_at
from messages m
join message_threads t on t.id = m.thread_id
join leads l on l.migrated_thread_id = t.id
where not exists (
  select 1 from lead_messages lm where lm.migrated_message_id = m.id
);

-- ---------- backfill: repoint email_sends audit rows ----------
update email_sends es
set lead_id = l.id
from leads l
where l.migrated_thread_id = es.thread_id
  and es.thread_id is not null
  and es.lead_id is null;

-- Refresh PostgREST's schema cache so the new columns are immediately usable.
notify pgrst, 'reload schema';
