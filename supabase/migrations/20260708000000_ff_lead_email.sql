-- Furnished Finder "New Tenant Lead" (housing request) emails are no-reply but
-- carry the lead's DIRECT email/phone. We email the lead directly and route their
-- replies back via a per-lead reply token (lr+<token>@<inbound_domain>).
alter table leads add column if not exists reply_token text;

create unique index if not exists leads_reply_token_idx
  on leads (reply_token)
  where reply_token is not null;

notify pgrst, 'reload schema';
