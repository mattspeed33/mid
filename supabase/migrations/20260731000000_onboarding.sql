-- Marks when an owner finishes (or explicitly skips) the new-client onboarding
-- wizard. Null = never completed — the home page redirects to /onboarding until
-- this is set. Without this flag a brand-new owner (no settings row yet) is
-- indistinguishable from a returning owner who just hasn't connected Gmail.
alter table settings
  add column if not exists onboarded_at timestamptz;

-- Refresh PostgREST's schema cache so the new column is immediately usable.
notify pgrst, 'reload schema';
