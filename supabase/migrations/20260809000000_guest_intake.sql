-- The guest-details intake: the five things you need before handing over keys
-- (date of birth, phone, employer, employer phone, a photo of their ID), asked
-- one question at a time at a public /intake/<token> page.
--
-- Its own table rather than columns on reservations, for three reasons: it
-- carries a public token, it carries PII plus a pointer to an identity
-- document, and it has its own sent → opened → submitted lifecycle that a
-- reservation has no room for.
--
-- One intake per reservation (unique index below), and the token is minted once
-- and never rotated — so a link already sitting in a guest's inbox keeps working
-- after the operator hits "Resend".
create table if not exists guest_intakes (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  reservation_id uuid not null references reservations (id) on delete cascade,
  token text not null unique,          -- public access key for /intake/<token>
  status text not null default 'sent'
    check (status in ('sent', 'opened', 'submitted')),

  -- What the guest submits. All nullable: the row exists from the moment the
  -- link is generated, and stays empty until they finish the form.
  date_of_birth date,
  phone text,
  employer text,
  employer_phone text,

  -- The identity document lives in the PRIVATE guest-documents bucket, so this
  -- is an object path — never a public URL. Operators read it through a
  -- short-lived signed URL (see /api/guest-doc/<id>).
  id_doc_path text,
  id_doc_name text,
  id_doc_type text,
  id_doc_size int,

  opened_at timestamptz,
  submitted_at timestamptz,
  submitted_ip text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists guest_intakes_reservation_idx
  on guest_intakes (reservation_id);
create index if not exists guest_intakes_owner_idx on guest_intakes (owner_id);
create index if not exists guest_intakes_token_idx on guest_intakes (token);

drop trigger if exists guest_intakes_set_updated_at on guest_intakes;
create trigger guest_intakes_set_updated_at
  before update on guest_intakes
  for each row execute function set_updated_at();

-- A driver's licence or passport must never sit behind a guessable URL, so this
-- bucket is private — unlike property-photos, which is public precisely so the
-- portal can render listing images with no auth. Reads go through signed URLs
-- minted by an owner-scoped route handler.
insert into storage.buckets (id, name, public)
values ('guest-documents', 'guest-documents', false)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
