-- SG-20261217-01  Home page slider images, Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  public.hero_slides, one row per image in the home page slider:
--          path        where the full-size image sits in the hire-images bucket
--                      (<uploader id>/<file>), about 2000 px wide
--          path_small  a smaller copy for phones (about 1280 px wide), same bucket
--          focus       which part of the image stays in view when the screen crops it:
--                      left, centre or right
--          sort_order  the order the images play in, lowest first
--          status      published = in the slider, draft = hidden
--        No storage change: the files go in the existing public hire-images bucket,
--        which editors already upload to (their own folder) and delete from.
-- Why:   The client wants to choose the home page header images themselves, and have
--        them play as a slider behind the fixed heading.
-- Who can do what after this migration:
--          anon (any visitor)      reads published slider images, public columns only
--                                  (not who uploaded them or when)
--          authenticated           the same as a visitor, unless they are an editor
--          editor                  a signed-in user whose app_metadata.role = 'editor':
--                                  reads every slider image, adds files from their own
--                                  folder, changes focus, order and status, and removes any
-- Assumes: SG-20261211-01 and -03 are applied (secure baseline, the hire-images bucket
--          and private.set_updated_at()); public.hero_slides does not exist yet.
-- Rollback: supabase/rollbacks/07_hero_slides.rollback.sql
-- Dry run:  supabase/dryruns/07_hero_slides.dryrun.sql

set lock_timeout = '5s';

-- -------------------------------------------------------------------- slides
-- File names are limited to letters, numbers, dot, dash and underscore (what the
-- editor's uploader produces), so a path is always safe inside an image address.

create table public.hero_slides (
  id          uuid primary key default gen_random_uuid(),
  path        text not null unique
              check (path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$' and char_length(path) <= 300),
  path_small  text unique
              check (path_small is null
                     or (path_small ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$' and char_length(path_small) <= 300)),
  focus       text not null default 'right' check (focus in ('left', 'centre', 'right')),
  sort_order  integer not null default 0,
  status      text not null default 'published' check (status in ('draft', 'published')),
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.hero_slides enable row level security;

create index hero_slides_uploaded_by_idx on public.hero_slides (uploaded_by);

create trigger hero_slides_set_updated_at
  before update on public.hero_slides
  for each row execute function private.set_updated_at();

-- -------------------------------------------------------------------- grants
-- Start from nothing, then grant exactly what each role needs. Editors may set
-- the files, focus, order and status when adding; afterwards only the focus,
-- order and status change. Who uploaded it and when are filled in by the database.

revoke all on public.hero_slides from public, anon, authenticated;
grant select (id, path, path_small, focus, sort_order, status) on public.hero_slides to anon;
grant select, delete on public.hero_slides to authenticated;
grant insert (path, path_small, focus, sort_order, status) on public.hero_slides to authenticated;
grant update (focus, sort_order, status) on public.hero_slides to authenticated;
grant all on public.hero_slides to service_role;

-- ------------------------------------------------------------------ policies
-- Editor check: role comes from app_metadata, which users cannot edit themselves.

create policy "Visitors read published slider images"
  on public.hero_slides for select to anon
  using (status = 'published');

create policy "Users read published slider images, editors read all"
  on public.hero_slides for select to authenticated
  using (
    status = 'published'
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Editors add their own uploads as slider images"
  on public.hero_slides for insert to authenticated
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
    and split_part(path, '/', 1) = (select auth.uid())::text
    and (path_small is null or split_part(path_small, '/', 1) = (select auth.uid())::text)
  );

create policy "Editors change slider images"
  on public.hero_slides for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors remove slider images"
  on public.hero_slides for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');
