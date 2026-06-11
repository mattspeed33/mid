-- Modernova: guest email — Phase E2 (templates + variables). Reusable message
-- templates with {token} variables, rendered against a reservation/property at
-- send time. Idempotent.

do $$ begin
  create type email_template_kind as enum ('welcome', 'check_in', 'check_out', 'custom');
exception when duplicate_object then null; end $$;

create table if not exists email_templates (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  subject    text not null default '',
  body       text not null default '',
  kind       email_template_kind not null default 'custom',
  enabled    boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists email_templates_set_updated_at on email_templates;
create trigger email_templates_set_updated_at
  before update on email_templates
  for each row execute function set_updated_at();

-- Seed one default per automation kind (only if that kind doesn't exist yet).
insert into email_templates (name, kind, subject, body)
select 'Welcome', 'welcome',
  'Your stay at {property_name} is confirmed',
  $body$Hi {guest_name},

We're looking forward to hosting you at {property_name}!

Check-in: {check_in} at {check_in_time}
Check-out: {check_out} at {check_out_time}
Nights: {nights}

We'll send check-in details closer to your arrival. Just reply to this email with any questions.

— {company_name}$body$
where not exists (select 1 from email_templates where kind = 'welcome');

insert into email_templates (name, kind, subject, body)
select 'Check-in instructions', 'check_in',
  'Check-in details for {property_name}',
  $body$Hi {guest_name},

Here's everything you need to get in at {property_name}:

Address: {property_address}
Check-in time: {check_in_time}
WiFi: {property_wifi}
Lockbox code: {lockbox_code}
Parking: {parking}

House rules: {house_rules}

Enjoy your stay — reply here if you need anything.

— {company_name}$body$
where not exists (select 1 from email_templates where kind = 'check_in');

insert into email_templates (name, kind, subject, body)
select 'Checkout reminder', 'check_out',
  'Checkout reminder for {property_name}',
  $body$Hi {guest_name},

A quick reminder that checkout is {check_out} by {check_out_time}.

Before you head out:
- Trash day is {trash_day} — please take trash out if it lines up
- Lock up and return any keys to the lockbox ({lockbox_code})

Thanks so much for staying with us!

— {company_name}$body$
where not exists (select 1 from email_templates where kind = 'check_out');

-- Refresh PostgREST's schema cache so the new table is queryable now.
notify pgrst, 'reload schema';
