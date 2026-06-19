-- The clickable Furnished Finder thread link (the "Reply to This Message" button's
-- href). external_id stores a NORMALIZED form of this for stable thread matching,
-- which strips query params and can't be opened reliably — so keep the raw URL
-- separately for display so the operator can jump straight into the FF thread.
alter table leads add column if not exists ff_thread_url text;
