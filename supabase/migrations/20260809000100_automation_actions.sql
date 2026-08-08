-- Automations grow an event trigger and a set of actions.
--
-- Until now every rule was date-based (a daily cron matching check_in/check_out)
-- and the only thing a rule could do was send a template — automations.template_id
-- *was* the action. Approving a booking request is an event, not a date, and the
-- work it should kick off is three artifacts: the Stripe payment link, the lease,
-- and the guest-details intake form.
--
-- The model stays intact: `actions` produces the artifacts, `template_id` still
-- delivers them (the template renders {stripe_checkout_link}, {lease_link} and
-- {intake_link}). The existing unique index on email_sends (automation_id,
-- reservation_id) keeps a double approval from double-sending.
--
-- Split from 20260809000000 on purpose: Postgres forbids *using* an enum value
-- in the same transaction that adds it, and keeping the two apart means this
-- file's seed can never trip over that rule.
alter type automation_trigger add value if not exists 'on_booking_approved';

alter table automations
  add column if not exists actions text[] not null default '{}';

-- Seed the delivery template for owners who already have templates. New owners
-- create their own via createTemplate() — there is no per-owner bootstrap — so
-- this deliberately targets existing owners only, guarded by name so re-running
-- can't duplicate it.
insert into email_templates (owner_id, name, kind, subject, body)
select o.owner_id, 'Welcome — lease, payment & details', 'custom',
  'Your stay at {property_name} — three quick things',
  $body$Hi {guest_name},

You're confirmed for {property_name}, {check_in} → {check_out} ({stay_length}).

Three quick things to wrap up, in any order:

1. Review and sign your lease
{lease_link}

2. Set up payment — {monthly_rent}/month, {due_today} due today
{stripe_checkout_link}

3. Send us a few details (takes about a minute)
{intake_link}

Just reply to this email if anything looks off.

— {company_name}$body$
from (select distinct owner_id from email_templates) o
where not exists (
  select 1 from email_templates t
  where t.owner_id = o.owner_id
    and t.name = 'Welcome — lease, payment & details'
);

notify pgrst, 'reload schema';
