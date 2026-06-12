-- Modernova: per-entity Stripe accounts. Each LLC has its own Stripe account
-- (separate bank/books), so payment links are created on the entity's account
-- and webhooks verify against its secret. Stored on entity_prefs; the global
-- STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET env vars remain the fallback.
-- (Sensitive — consider encrypting at rest / a secrets manager for production.)

alter table entity_prefs
  add column if not exists stripe_secret_key     text,
  add column if not exists stripe_webhook_secret text;

notify pgrst, 'reload schema';
