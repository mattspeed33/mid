-- The Stripe customer behind a reservation, so the operator can jump straight to
-- that guest's account in the Stripe dashboard — to change a card, refund, or
-- cancel — instead of searching Stripe by name and hoping they pick the right one.
--
-- Not derivable from anything we already store: reservations keep the payment
-- LINK url, which is per-reservation, not per-customer. The id only exists once
-- the guest actually checks out, so this is populated by the Stripe webhook and
-- by the reconcile pass, and stays null until then.
alter table reservations
  add column if not exists stripe_customer_id text;

create index if not exists reservations_stripe_customer_idx
  on reservations (stripe_customer_id)
  where stripe_customer_id is not null;

notify pgrst, 'reload schema';
