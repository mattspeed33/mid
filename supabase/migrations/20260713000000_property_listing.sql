-- Listing content for the Airbnb-style tenant portal: a marketing description,
-- short headline, the source FurnishedFinder URL, a curated amenities list, and a
-- table of uploaded photos. Photos live in a public Storage bucket; this table
-- just holds their public URLs + display order.

alter table properties
  add column if not exists description text,
  add column if not exists headline text,
  add column if not exists furnishedfinder_url text,
  add column if not exists amenities jsonb not null default '[]'::jsonb;

create table if not exists property_photos (
  id          uuid primary key default gen_random_uuid(),
  owner_id    text not null,
  property_id uuid not null references properties(id) on delete cascade,
  url         text not null,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists property_photos_property_idx
  on property_photos (property_id, sort_order);

-- Public bucket so the token-scoped portal can render images via their public URL.
-- Uploads go through the service-role client (RLS bypassed); public buckets serve
-- objects without auth. If this insert lacks permission, create the bucket in the
-- Supabase dashboard (Storage -> New bucket "property-photos", public).
insert into storage.buckets (id, name, public)
values ('property-photos', 'property-photos', true)
on conflict (id) do nothing;

-- Refresh PostgREST's schema cache so the new columns/table are immediately usable.
notify pgrst, 'reload schema';
