-- Gmail reply sync: dedup inbound messages by their Gmail message id so repeated
-- syncs (inbox-load + cron) never double-insert a reply.

alter table messages
  add column if not exists gmail_message_id text;

create unique index if not exists messages_gmail_msg_idx
  on messages (owner_id, gmail_message_id)
  where gmail_message_id is not null;

notify pgrst, 'reload schema';
