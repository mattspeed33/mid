-- Modernova V2: record activity log. A generic, append-only audit trail that
-- powers the Activity tab on every record surface (properties, reservations,
-- and future record types). One row per meaningful change. Idempotent.

create table if not exists record_events (
  id          uuid primary key default gen_random_uuid(),
  -- record_type + record_id identify the subject; kept as text/uuid (not FKs)
  -- so the log survives the record's deletion and serves any record type.
  record_type text not null,            -- 'property' | 'reservation'
  record_id   uuid not null,
  actor       text not null default 'You',  -- 'You' | 'iCal sync' | 'System'
  verb        text not null,            -- 'created' | 'updated' | 'linked' | 'unlinked' | 'synced'
  field       text,                     -- changed field key, when applicable
  detail      text,                     -- rendered human summary, e.g. 'Status set to Active'
  created_at  timestamptz not null default now()
);

-- Newest-first reads, scoped to one record.
create index if not exists record_events_record_idx
  on record_events (record_type, record_id, created_at desc);

-- Refresh PostgREST's schema cache so the new table is queryable now.
notify pgrst, 'reload schema';
