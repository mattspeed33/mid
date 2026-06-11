-- Modernova: lease + payment links on reservations, and a seeded "Lease &
-- payment" email template that links to both. Stripe checkout is a manual link
-- field for now (paste a Stripe Payment Link); auto-generated sessions come
-- later. Idempotent.

alter table reservations
  add column if not exists lease_url    text,
  add column if not exists checkout_url text;

insert into email_templates (name, kind, subject, body)
select 'Lease & payment', 'custom',
  'Your lease & payment for {property_name}',
  $body$Hi {guest_name},

We're excited to host you at {property_name} from {check_in} to {check_out}.

To confirm your stay, please take care of two quick things:

1. Sign your lease: {lease_link}
2. Complete payment ({total}): {stripe_checkout_link}

Once both are done you're all set — we'll send check-in details before your arrival.

Questions? Just reply to this email.

— {company_name}$body$
where not exists (select 1 from email_templates where name = 'Lease & payment');

-- Refresh PostgREST's schema cache so the new columns are queryable now.
notify pgrst, 'reload schema';
