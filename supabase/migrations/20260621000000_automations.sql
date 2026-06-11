-- Modernova: guest email — Phase E3 (automations). Date-triggered rules that
-- send a template to a reservation's guest (welcome / check-in / checkout).
-- A daily cron evaluates them; email_sends dedupes so each rule fires once per
-- reservation. Idempotent.

do $$ begin
  create type automation_trigger as enum
    ('before_check_in', 'on_check_in', 'before_check_out');
exception when duplicate_object then null; end $$;

create table if not exists automations (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  enabled            boolean not null default false,
  template_id        uuid references email_templates (id) on delete set null,
  trigger            automation_trigger not null default 'before_check_in',
  offset_days        int not null default 0,
  filter_platform    platform,
  filter_property_id uuid references properties (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

drop trigger if exists automations_set_updated_at on automations;
create trigger automations_set_updated_at
  before update on automations
  for each row execute function set_updated_at();

-- One automated send per (automation, reservation). Manual sends have a null
-- automation_id and are unaffected by this partial unique index.
create unique index if not exists email_sends_auto_res_idx
  on email_sends (automation_id, reservation_id)
  where automation_id is not null;

-- Seed three rules (disabled) wired to the seeded templates, so there's a
-- ready starting point to enable.
insert into automations (name, enabled, template_id, trigger, offset_days)
select 'Welcome — 3 days before check-in', false, t.id, 'before_check_in', 3
from email_templates t
where t.kind = 'welcome'
  and not exists (
    select 1 from automations a
    where a.trigger = 'before_check_in' and a.template_id = t.id
  );

insert into automations (name, enabled, template_id, trigger, offset_days)
select 'Check-in instructions — on check-in day', false, t.id, 'on_check_in', 0
from email_templates t
where t.kind = 'check_in'
  and not exists (
    select 1 from automations a
    where a.trigger = 'on_check_in' and a.template_id = t.id
  );

insert into automations (name, enabled, template_id, trigger, offset_days)
select 'Checkout reminder — 1 day before checkout', false, t.id, 'before_check_out', 1
from email_templates t
where t.kind = 'check_out'
  and not exists (
    select 1 from automations a
    where a.trigger = 'before_check_out' and a.template_id = t.id
  );

-- Refresh PostgREST's schema cache so the new table is queryable now.
notify pgrst, 'reload schema';
