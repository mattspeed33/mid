-- The send gate in advanceConversation() only emails when lead_autonomy='auto';
-- every other value silently stages a draft and never sends. The app's code
-- default (DEFAULT_SETTINGS in src/lib/types.ts) is already 'auto', but this
-- column was created with a 'review' default (20260629000000_leads.sql), and
-- loadOwnerSettings() lets the stored row win — so existing owners are stuck on
-- 'review' and no FF replies ever go out. Align the column default with the code
-- and flip existing review-mode owners to auto so the AI starts replying.
alter table settings alter column lead_autonomy set default 'auto';
update settings set lead_autonomy = 'auto' where lead_autonomy = 'review';
