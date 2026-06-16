-- Email the owner when a new lead is captured. Default on; the operator can mute
-- it (e.g. in full-auto mode) from Settings → AI & Pipeline.
alter table settings
  add column if not exists notify_new_leads boolean not null default true;

notify pgrst, 'reload schema';
