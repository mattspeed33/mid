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

Here are the details for your stay at {property_name}:

Dates: {check_in} → {check_out} ({stay_length})
Monthly rent: {monthly_rent}/month
One-time fees (cleaning + pet): {fees_total}
Total for the stay: {total}

To book, two quick steps:
1. Sign your lease: {lease_link}
2. Start your payment plan: {stripe_checkout_link}

Due today to reserve: {due_today} (first month + one-time fees). The final month is prorated, so you only pay for the days you stay.

Questions? Just reply to this email.

— {company_name}$body$
where not exists (select 1 from email_templates where name = 'Lease & payment');

-- Refresh PostgREST's schema cache so the new columns are queryable now.
notify pgrst, 'reload schema';
