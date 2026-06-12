-- Multi-tenancy: add owner_id (the Clerk user id) to every per-row table and
-- re-key the two singletons (settings, entity_prefs) per owner. Existing rows
-- are backfilled to the first owner (Matt). Idempotent: the per-row loop uses
-- IF NOT EXISTS / WHERE owner_id IS NULL, and the singleton swaps are guarded so
-- re-running is safe.
--
-- App-layer scoping (every server action filters/stamps owner_id via
-- currentOwner()) is the enforcement for v1; RLS is a later hardening step.

do $$
declare
  t text;
  owner constant text := 'user_3F3NE8u8xfParf6ve9dIQsFXQga';
  tbls text[] := array[
    'properties','transactions','reservations','ical_feeds','record_events',
    'utilities','appliances','paint_colors','flooring',
    'message_threads','messages','email_templates','automations','email_sends'
  ];
begin
  foreach t in array tbls loop
    execute format('alter table %I add column if not exists owner_id text', t);
    execute format('update %I set owner_id = %L where owner_id is null', t, owner);
    execute format('alter table %I alter column owner_id set not null', t);
    execute format('create index if not exists %I on %I(owner_id)', t || '_owner_idx', t);
  end loop;
end $$;

-- settings: was a singleton (id boolean pk). Re-key to one row per owner.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'settings' and column_name = 'id'
  ) then
    alter table settings add column if not exists owner_id text;
    update settings set owner_id = 'user_3F3NE8u8xfParf6ve9dIQsFXQga' where owner_id is null;
    alter table settings alter column owner_id set not null;
    alter table settings drop constraint if exists settings_pkey;
    alter table settings add primary key (owner_id);
    alter table settings drop column id;
  end if;
end $$;

-- entity_prefs: was keyed by (entity). Re-key to (owner_id, entity).
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_name = 'entity_prefs' and column_name = 'owner_id'
  ) then
    alter table entity_prefs add column owner_id text;
    update entity_prefs set owner_id = 'user_3F3NE8u8xfParf6ve9dIQsFXQga';
    alter table entity_prefs alter column owner_id set not null;
    alter table entity_prefs drop constraint if exists entity_prefs_pkey;
    alter table entity_prefs add primary key (owner_id, entity);
  end if;
end $$;

notify pgrst, 'reload schema';
