-- SG-20261211-02  Blog (public site), Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- This is the blog migration approved and applied for First Place EMS
-- (SG-20261208-01), with three differences:
--   1. this header;
--   2. "create or replace" on the shared trigger function, so this and the hire
--      catalogue migration can be applied in either order;
--   3. no "create schema private" or "revoke all on schema private". The secure
--      baseline (SG-20261211-01) already created the schema, and that revoke
--      would have removed the access signed-in users need for policy helpers
--      such as private.is_server_side().
--
-- What:  Creates the blog.
--          public.blog_categories   categories for articles
--          public.blog_posts        articles (draft or published)
--          storage bucket           blog-images (public files, editor-only uploads)
--          private.set_updated_at() trigger function that stamps updated_at
-- Why:   The client writes articles at /admin. The website reads published articles
--        with the publishable key and renders them as HTML for visitors and Google.
-- Who can do what after this migration:
--          anon (any visitor)      read published posts (public columns only) and categories
--          authenticated           the same as a visitor, unless they are an editor
--          editor                  a signed-in user whose app_metadata.role = 'editor'
--                                  (set server-side only): read, add, change and delete
--                                  posts and categories, upload images to their own folder
-- Assumes: the secure baseline (SG-20261211-01) is applied, so nothing is granted
--          automatically and every grant below is explicit. public.blog_posts,
--          public.blog_categories and the blog-images bucket do not exist yet.
-- Rollback: supabase/rollbacks/01_blog_public_site.rollback.sql
-- Dry run:  supabase/dryruns/01_blog_public_site.dryrun.sql

set lock_timeout = '5s';

-- ---------------------------------------------------------------- categories

create table public.blog_categories (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique
             check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

alter table public.blog_categories enable row level security;

-- --------------------------------------------------------------------- posts

create table public.blog_posts (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique
                  check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 90),
  title           text not null check (char_length(btrim(title)) between 1 and 160),
  excerpt         text check (excerpt is null or char_length(excerpt) <= 320),
  content_html    text not null default '' check (char_length(content_html) <= 300000),
  cover_image_url text check (cover_image_url is null or cover_image_url ~ '^https://'),
  cover_image_alt text check (cover_image_alt is null or char_length(cover_image_alt) <= 220),
  category_id     uuid references public.blog_categories (id) on delete set null,
  status          text not null default 'draft' check (status in ('draft', 'published')),
  published_at    timestamptz,
  seo_title       text check (seo_title is null or char_length(seo_title) <= 80),
  seo_description text check (seo_description is null or char_length(seo_description) <= 220),
  author_name     text check (author_name is null or char_length(author_name) <= 80),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint blog_posts_published_has_date check (status <> 'published' or published_at is not null)
);

alter table public.blog_posts enable row level security;

create index blog_posts_published_idx on public.blog_posts (published_at desc) where status = 'published';
create index blog_posts_category_id_idx on public.blog_posts (category_id);
create index blog_posts_created_by_idx on public.blog_posts (created_by);

-- ---------------------------------------------------------------- updated_at

create or replace function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated;

create trigger blog_posts_set_updated_at
  before update on public.blog_posts
  for each row execute function private.set_updated_at();

-- -------------------------------------------------------------------- grants
-- Start from nothing, then grant exactly what each role needs.

revoke all on public.blog_categories from public, anon, authenticated;
revoke all on public.blog_posts from public, anon, authenticated;

grant select on public.blog_categories to anon;
grant select, insert, update, delete on public.blog_categories to authenticated;
grant all on public.blog_categories to service_role;

-- Visitors get the public columns only (not created_by or created_at).
grant select (
  id, slug, title, excerpt, content_html, cover_image_url, cover_image_alt, category_id,
  status, published_at, updated_at, seo_title, seo_description, author_name
) on public.blog_posts to anon;
grant select, insert, update, delete on public.blog_posts to authenticated;
grant all on public.blog_posts to service_role;

-- ------------------------------------------------------------------ policies
-- Editor check: role comes from app_metadata, which users cannot edit themselves.

create policy "Visitors read categories"
  on public.blog_categories for select to anon
  using (true);

create policy "Signed-in users read categories"
  on public.blog_categories for select to authenticated
  using (true);

create policy "Editors add categories"
  on public.blog_categories for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors change categories"
  on public.blog_categories for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors delete categories"
  on public.blog_categories for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Visitors read published posts"
  on public.blog_posts for select to anon
  using (status = 'published' and published_at <= now());

create policy "Signed-in users read published posts, editors read all"
  on public.blog_posts for select to authenticated
  using (
    (status = 'published' and published_at <= now())
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Editors add posts"
  on public.blog_posts for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors change posts"
  on public.blog_posts for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors delete posts"
  on public.blog_posts for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

-- ------------------------------------------------------------------- storage
-- Blog images are genuinely public, so the bucket is public: files are served
-- by URL without a SELECT policy. Uploads are limited to editors, to a folder
-- named after their own user id, to images, and to 5 MB.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blog-images', 'blog-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Blog editors list their own images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'blog-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Blog editors upload to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'blog-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Blog editors replace their own images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'blog-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  )
  with check (
    bucket_id = 'blog-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Blog editors delete their own images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'blog-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );
