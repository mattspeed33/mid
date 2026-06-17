-- Steel replaces Browserbase for the FF browser agent. Instead of a persistent
-- context id, we persist the captured auth state (cookies + localStorage) and
-- replay it into each session via Steel's sessionContext. context_id stays for
-- backward-compat but is unused going forward.
alter table ff_connections
  add column if not exists auth_context jsonb;

notify pgrst, 'reload schema';
