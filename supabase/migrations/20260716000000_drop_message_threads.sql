-- Retire the legacy inbox tables. APPLY ONLY AFTER a soak period in which the app
-- has run entirely on the lead spine (no reads/writes to message_threads/messages)
-- and 20260714000000_unify_conversations.sql has backfilled every thread into a
-- lead. Verify first:
--   select count(*) from message_threads;                                  -- N
--   select count(*) from leads where migrated_thread_id is not null;       -- = N
--   select count(*) from messages;                                         -- M
--   select count(*) from lead_messages where migrated_message_id is not null; -- = M
--
-- This is destructive and irreversible. The matching dead code (the thread server
-- actions in src/actions/inbox.ts + email.ts, and the MessageThread/Message types)
-- should be removed in the same change.

-- email_sends.thread_id FK references message_threads; drop it first (the lead_id
-- column added in the unify migration is the replacement, already backfilled).
alter table email_sends drop column if exists thread_id;

drop table if exists messages;
drop table if exists message_threads;
-- The message_direction enum is retained (harmless) in case any audit tooling
-- still references it; drop manually later if desired.

notify pgrst, 'reload schema';
