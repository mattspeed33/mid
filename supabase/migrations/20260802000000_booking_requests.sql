-- A guest's booking request from the portal, as a first-class record.
--
-- Previously submitBookingRequest() only stamped the lead: needs_attention +
-- an attention_reason string that crammed the guest count, pet flag and
-- message together, so the operator could never see the actual form, edit it,
-- approve it or decline it. One row per submission (a lead can request again
-- after a decline, or for different dates), each with its own status.
--
-- Still a soft hold: no reservation exists, and the dates stay bookable, until
-- the operator approves.
create table if not exists booking_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  lead_id uuid not null references leads (id) on delete cascade,
  property_id uuid not null references properties (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  check_in date not null,
  check_out date not null,
  guests int,
  bringing_pet boolean not null default false,
  message text,
  -- Contact details as submitted. Copied rather than joined so the request
  -- still reads correctly after the lead's details are later edited.
  guest_name text,
  guest_email text,
  guest_phone text,
  -- What the guest was shown at submit time, computed with the same pricing
  -- engine the reservation will use. The approve UI diffs this against the
  -- live total so an operator never silently rebills a guest.
  quoted_total numeric(12, 2),
  decline_reason text,
  reservation_id uuid references reservations (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists booking_requests_owner_status_idx
  on booking_requests (owner_id, status, created_at desc);
create index if not exists booking_requests_lead_idx on booking_requests (lead_id);

drop trigger if exists booking_requests_set_updated_at on booking_requests;
create trigger booking_requests_set_updated_at
  before update on booking_requests
  for each row execute function set_updated_at();

-- Approving a request used to discard the guest count and pet declaration:
-- reservations had nowhere to put them (pet_fee is money, not a flag).
alter table reservations
  add column if not exists guests int,
  add column if not exists bringing_pet boolean not null default false;

-- Backfill: every lead still holding an un-actioned booking request becomes a
-- pending row, so requests submitted before this table existed are not lost.
-- guests / bringing_pet aren't recoverable from the free-text attention_reason,
-- so they stay null and the operator fills them in on the request card; the
-- original text is preserved verbatim as the message.
-- Guarded by NOT EXISTS so re-running the migration can't duplicate rows.
insert into booking_requests (
  owner_id, lead_id, property_id, status, check_in, check_out,
  message, guest_name, guest_email, guest_phone, created_at
)
select
  l.owner_id, l.id, l.property_id, 'pending',
  l.desired_check_in, l.desired_check_out,
  l.attention_reason, l.guest_name, l.guest_email, l.guest_phone,
  coalesce(l.last_activity_at, now())
from leads l
where l.last_ai_action = 'booking_request'
  and l.reservation_id is null
  and l.property_id is not null
  and l.desired_check_in is not null
  and l.desired_check_out is not null
  and not exists (
    select 1 from booking_requests br where br.lead_id = l.id
  );

notify pgrst, 'reload schema';
