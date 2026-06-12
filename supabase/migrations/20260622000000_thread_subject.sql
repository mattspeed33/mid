-- Modernova: give each inbox conversation a subject (email-client feel — the
-- conversation title + the subject replies reuse). Idempotent.

alter table message_threads
  add column if not exists subject text;

notify pgrst, 'reload schema';
