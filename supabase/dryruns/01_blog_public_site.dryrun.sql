-- DRY-RUN-ONLY_SG-20261211-02.sql : changes nothing. Runs the whole migration
-- inside one block that always ends in an exception, so it all rolls back.
-- Then tests it as a visitor, a signed-in non-editor and an editor, using TEST
-- rows that are rolled back with everything else.
-- Send the whole file as ONE query.
set local statement_timeout = '60s';
do $dry$
declare
  v_before jsonb;
  v_after  jsonb;
  v_check  text := '';
  v_n      int;
  v_cat    uuid;
  v_pub    uuid;
  v_draft  uuid;
  v_future uuid;
  v_ts     timestamptz;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'buckets',   (select count(*) from storage.buckets),
    'auth_private_usage', has_schema_privilege('authenticated', 'private', 'USAGE')
  ) into v_before;

  -- ===== migration body (unchanged except the set lock_timeout line, done above)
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
  -- ===== end of migration body

  -- Structure
  v_check := v_check || ' | rls cats=' || (select relrowsecurity from pg_class where oid = 'public.blog_categories'::regclass)
    || ' posts=' || (select relrowsecurity from pg_class where oid = 'public.blog_posts'::regclass);
  v_check := v_check || ' policies public=' || (select count(*) from pg_policies where schemaname = 'public')
    || ' storage=' || (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'Blog editors%')
    || ' storage_to_anon=' || (select count(*) from pg_policies where schemaname = 'storage' and 'anon' = any(roles));
  v_check := v_check || ' bucket=' || coalesce((select public::text || '/' || file_size_limit::text || '/' || array_to_string(allowed_mime_types, ',')
                                                  from storage.buckets where id = 'blog-images'), 'none');
  v_check := v_check || ' auth_private_usage=' || has_schema_privilege('authenticated', 'private', 'USAGE');
  v_check := v_check || ' set_updated_at_exec anon=' || has_function_privilege('anon', 'private.set_updated_at()', 'EXECUTE')
    || ' auth=' || has_function_privilege('authenticated', 'private.set_updated_at()', 'EXECUTE');
  v_check := v_check || ' anon_grants created_by=' || has_column_privilege('anon', 'public.blog_posts', 'created_by', 'SELECT')
    || ' posts_insert=' || has_table_privilege('anon', 'public.blog_posts', 'INSERT')
    || ' cats_insert=' || has_table_privilege('anon', 'public.blog_categories', 'INSERT');
  v_check := v_check || ' service_role posts=' || has_table_privilege('service_role', 'public.blog_posts', 'SELECT,INSERT,UPDATE,DELETE');

  -- TEST rows, created as the migration role (no JWT, so created_by is null)
  insert into public.blog_categories (slug, name) values ('test-dryrun', 'TEST category') returning id into v_cat;
  insert into public.blog_posts (slug, title, status, published_at, category_id, updated_at)
    values ('test-published', 'TEST published', 'published', now() - interval '1 hour', v_cat, '2000-01-01') returning id into v_pub;
  insert into public.blog_posts (slug, title, status, updated_at)
    values ('test-draft', 'TEST draft', 'draft', '2000-01-01') returning id into v_draft;
  insert into public.blog_posts (slug, title, status, published_at)
    values ('test-scheduled', 'TEST scheduled', 'published', now() + interval '1 day') returning id into v_future;

  -- As a visitor (anon): 1 published post, 1 category, no private columns, no writes
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(id) into v_n from public.blog_posts;
  v_check := v_check || ' | anon posts=' || v_n;
  select count(id) into v_n from public.blog_categories;
  v_check := v_check || ' cats=' || v_n;
  begin
    perform created_by from public.blog_posts limit 1;
    v_check := v_check || ' created_by=READABLE';
  exception when insufficient_privilege then
    v_check := v_check || ' created_by=denied';
  end;
  begin
    insert into public.blog_posts (slug, title) values ('test-anon', 'TEST anon');
    v_check := v_check || ' insert=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' insert=denied';
  end;
  execute 'set local role postgres';

  -- As a signed-in user who is not an editor: same as a visitor, no writes
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated',
    'app_metadata', json_build_object('provider', 'email'))::text, true);
  select count(id) into v_n from public.blog_posts;
  v_check := v_check || ' | user posts=' || v_n;
  begin
    insert into public.blog_posts (slug, title, created_by) values ('test-user', 'TEST user', null);
    v_check := v_check || ' insert=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' insert=denied';
  end;
  update public.blog_posts set title = 'TEST changed by user' where id = v_pub;
  get diagnostics v_n = row_count;
  v_check := v_check || ' update=' || v_n;
  delete from public.blog_posts where id = v_pub;
  get diagnostics v_n = row_count;
  v_check := v_check || ' delete=' || v_n;
  begin
    insert into public.blog_categories (slug, name) values ('test-user-cat', 'TEST user category');
    v_check := v_check || ' cat_insert=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' cat_insert=denied';
  end;
  -- A user who sets role=editor in their own user_metadata must not become an editor
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated',
    'user_metadata', json_build_object('role', 'editor'))::text, true);
  select count(id) into v_n from public.blog_posts;
  v_check := v_check || ' user_metadata_editor posts=' || v_n;
  execute 'set local role postgres';

  -- As an editor: sees drafts and scheduled posts, can add, change and delete
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000b', 'role', 'authenticated',
    'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  select count(id) into v_n from public.blog_posts;
  v_check := v_check || ' | editor posts=' || v_n;
  insert into public.blog_posts (slug, title, created_by) values ('test-editor', 'TEST editor', null);
  v_check := v_check || ' insert=ok';
  update public.blog_posts set title = 'TEST draft edited' where id = v_draft;
  get diagnostics v_n = row_count;
  v_check := v_check || ' update=' || v_n;
  delete from public.blog_posts where id = v_future;
  get diagnostics v_n = row_count;
  v_check := v_check || ' delete=' || v_n;
  insert into public.blog_categories (slug, name) values ('test-editor-cat', 'TEST editor category');
  v_check := v_check || ' cat_insert=ok';
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  select updated_at into v_ts from public.blog_posts where id = v_draft;
  v_check := v_check || ' | updated_at_stamped=' || (v_ts > timestamptz '2000-01-02');

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'buckets',   (select count(*) from storage.buckets)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261211-02 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
