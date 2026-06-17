-- Direct-outreach controls for "New Tenant Lead" (housing request) leads: whether
-- the AI auto-sends the first email, plus tone + guidance for how it should read.
alter table settings
  add column if not exists auto_outreach boolean not null default true;
alter table settings add column if not exists outreach_tone text;
alter table settings add column if not exists outreach_instructions text;

notify pgrst, 'reload schema';
