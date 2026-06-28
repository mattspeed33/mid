-- Engagement source of truth: when did the guest last reply to us? Denormalized
-- onto the lead so the pipeline board can render engagement without joining
-- lead_messages per row. Set on every inbound turn (see appendLeadMessage).
alter table leads add column if not exists last_inbound_at timestamptz;

-- Backfill from existing inbound messages so historical leads read correctly.
update leads l
set last_inbound_at = s.max_in
from (
  select lead_id, max(posted_at) as max_in
  from lead_messages
  where direction = 'in'
  group by lead_id
) s
where s.lead_id = l.id;

notify pgrst, 'reload schema';
