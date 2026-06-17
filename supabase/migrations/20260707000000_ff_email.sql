-- Email-only Furnished Finder: capture FF notifications from Gmail and reply
-- in-thread from the owner's Gmail. Store the threading metadata on the lead, and
-- dedup processed Gmail messages so the sync cron never re-replies.
alter table leads add column if not exists ff_reply_to text;
alter table leads add column if not exists ff_message_id text;
alter table leads add column if not exists ff_subject text;
alter table leads add column if not exists gmail_thread_id text;

create table if not exists ff_processed (
  owner_id text not null,
  gmail_message_id text not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, gmail_message_id)
);

notify pgrst, 'reload schema';
