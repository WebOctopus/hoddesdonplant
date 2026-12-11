-- SG-20261211-05  Photos library for hire images, Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  public.hire_media, one row per photo in the shared Photos library at /admin:
--          path       where the file sits in the hire-images bucket (<uploader id>/<file>)
--          file_name  the name it was uploaded with; spreadsheet imports and "Match by file
--                     name" find photos by it, ignoring capital letters, so it is unique
--          alt        default description, used when the photo is added to equipment
--        Storage: any editor may delete any file in hire-images (was: only files in their
--        own folder), so the shared library can remove an unused photo whoever uploaded it.
-- Why:   Editors share one library, and imports refer to photos by file name instead of
--        web address.
-- Who can do what after this migration:
--          anon (any visitor)      nothing on hire_media; photos reach visitors by their
--                                  public address, as before
--          authenticated           nothing, unless an editor
--          editor                  a signed-in user whose app_metadata.role = 'editor':
--                                  list library photos, add files from their own folder,
--                                  rename and describe photos, remove them, and delete any
--                                  file in hire-images
-- Assumes: SG-20261211-01 to -03 are applied; public.hire_media does not exist yet.
--          Photos uploaded before this migration stay where they are and keep working,
--          but are not listed in the library.
-- Rollback: supabase/rollbacks/03_photo_library.rollback.sql
-- Dry run:  supabase/dryruns/03_photo_library.dryrun.sql

set lock_timeout = '5s';

-- ------------------------------------------------------------------- library

create table public.hire_media (
  id          uuid primary key default gen_random_uuid(),
  path        text not null unique
              check (path ~ '^[0-9a-f-]{36}/[^/]+$' and char_length(path) <= 300),
  -- No slash, no "|" (the spreadsheet's separator between a file name and its
  -- description) and no line breaks (one photo per line in a spreadsheet cell).
  file_name   text not null
              check (char_length(btrim(file_name)) between 1 and 200
                     and file_name !~ '[/|]'
                     and file_name !~ '[[:cntrl:]]'),
  alt         text check (alt is null or char_length(alt) <= 220),
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.hire_media enable row level security;

create unique index hire_media_file_name_key on public.hire_media (lower(file_name));
create index hire_media_uploaded_by_idx on public.hire_media (uploaded_by);

create trigger hire_media_set_updated_at
  before update on public.hire_media
  for each row execute function private.set_updated_at();

-- -------------------------------------------------------------------- grants
-- Editors may set only the path, name and description; who uploaded it and when
-- are filled in by the database. After upload only the name and description change.

revoke all on public.hire_media from public, anon, authenticated;
grant select, delete on public.hire_media to authenticated;
grant insert (path, file_name, alt) on public.hire_media to authenticated;
grant update (file_name, alt) on public.hire_media to authenticated;
grant all on public.hire_media to service_role;

-- ------------------------------------------------------------------ policies
-- Editor check: role comes from app_metadata, which users cannot edit themselves.

create policy "Editors read the photo library"
  on public.hire_media for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors add their own uploads to the library"
  on public.hire_media for insert to authenticated
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
    and split_part(path, '/', 1) = (select auth.uid())::text
  );

create policy "Editors rename and describe library photos"
  on public.hire_media for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors remove library photos"
  on public.hire_media for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

-- ------------------------------------------------------------------- storage
-- Uploading, listing and replacing stay limited to the editor's own folder.

drop policy "Hire editors delete their own images" on storage.objects;

create policy "Hire editors delete images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'hire-images'
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );
