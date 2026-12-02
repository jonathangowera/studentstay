-- StudentStay: property photos (applied to the live database on 2 Dec 2026)

-- 1. Public bucket for property photos. Anyone with a link can view a photo,
--    which is what a public listing page needs. Photo links contain a random
--    id, so photos of a draft property are not guessable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 4194304,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Only people who manage a property may add or remove files in its folder.
-- Files live at <listing id>/<random id>.<ext>.
drop policy if exists "listing photos upload by manager" on storage.objects;
create policy "listing photos upload by manager" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_manage_listing(((storage.foldername(name))[1])::uuid)
  );

-- Removing a file through the storage API also needs a read rule on it.
-- Managers can see their own property's folder; public links work without this.
drop policy if exists "listing photos read by manager" on storage.objects;
create policy "listing photos read by manager" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_manage_listing(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "listing photos delete by manager" on storage.objects;
create policy "listing photos delete by manager" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_manage_listing(((storage.foldername(name))[1])::uuid)
  );

-- 2. The photos of a property: order, caption, one cover (position 0).
create table if not exists public.listing_photos (
  id           uuid primary key default gen_random_uuid(),
  listing_id   uuid not null references public.listings(id) on delete cascade,
  storage_path text not null unique,
  caption      text check (caption is null or char_length(caption) <= 140),
  position     integer not null default 0 check (position >= 0),
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  check (storage_path like listing_id::text || '/%')
);
create index if not exists listing_photos_listing_idx on public.listing_photos (listing_id, position);

create or replace function public.listing_photos_limit()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.listing_photos where listing_id = new.listing_id) >= 10 then
    raise exception 'PHOTO_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists listing_photos_limit on public.listing_photos;
create trigger listing_photos_limit before insert on public.listing_photos
  for each row execute function public.listing_photos_limit();

alter table public.listing_photos enable row level security;

drop policy if exists photo_read on public.listing_photos;
create policy photo_read on public.listing_photos for select to anon, authenticated
  using (public.can_see_listing(listing_id));

drop policy if exists photo_insert on public.listing_photos;
create policy photo_insert on public.listing_photos for insert to authenticated
  with check (public.can_manage_listing(listing_id) and created_by = auth.uid());

drop policy if exists photo_update on public.listing_photos;
create policy photo_update on public.listing_photos for update to authenticated
  using (public.can_manage_listing(listing_id)) with check (public.can_manage_listing(listing_id));

drop policy if exists photo_delete on public.listing_photos;
create policy photo_delete on public.listing_photos for delete to authenticated
  using (public.can_manage_listing(listing_id));

revoke all on public.listing_photos from anon, authenticated;
grant select (id, listing_id, storage_path, caption, position, created_at) on public.listing_photos to anon, authenticated;
grant insert (listing_id, storage_path, caption, position, created_by) on public.listing_photos to authenticated;
grant update (caption, position) on public.listing_photos to authenticated;
grant delete on public.listing_photos to authenticated;
