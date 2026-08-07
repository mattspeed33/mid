-- The reservation detail page reads a booking's conversation by walking
-- leads.reservation_id backwards. That column had no index (it only ever got
-- written, never queried), so every Messages tab render was a seq scan on leads.

create index if not exists leads_reservation_idx
  on leads (reservation_id)
  where reservation_id is not null;

notify pgrst, 'reload schema';
