-- Archive leads: set them aside (hidden from the pipeline) without deleting.
alter table leads add column if not exists archived boolean not null default false;
alter table leads add column if not exists archived_at timestamptz;

create index if not exists leads_archived_idx on leads (owner_id, archived);

notify pgrst, 'reload schema';
