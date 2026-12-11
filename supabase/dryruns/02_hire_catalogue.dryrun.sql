-- DRY-RUN-ONLY_SG-20261211-03.sql : changes nothing. Runs the whole migration
-- inside one block that always ends in an exception, so it all rolls back.
-- Then tests it as a visitor, a signed-in non-editor and an editor, using TEST
-- rows that are rolled back with everything else.
-- Send the whole file as ONE query.
set local statement_timeout = '60s';
do $dry$
declare
  v_before      jsonb;
  v_after       jsonb;
  v_check       text := '';
  v_n           int;
  v_cat_pub     uuid;
  v_cat_draft   uuid;
  v_prod_pub    uuid;
  v_prod_draft  uuid;
  v_prod_hidden uuid;
  v_ts          timestamptz;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'buckets',   (select count(*) from storage.buckets),
    'blog_rows', (select count(*) from public.blog_posts) + (select count(*) from public.blog_categories)
  ) into v_before;

  -- ===== migration body (unchanged except the set lock_timeout line, done above)
-- SG-20261211-03  Hire catalogue (public site), Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  Creates the hire catalogue.
--          public.hire_categories   categories of equipment (Mini Diggers, Dumpers ...)
--          public.hire_products     one row per piece of equipment for hire
--          storage bucket           hire-images (public files, editor-only uploads)
--          private.set_updated_at() trigger function that stamps updated_at (shared with
--                                   the blog; "create or replace" leaves it as it is)
-- Why:   The client edits their own equipment list. The website reads published
--        rows with the publishable key and renders them for visitors and Google.
-- Who can do what after this migration:
--          anon (any visitor)      read published categories, and published products in a
--                                  published category (public columns only)
--          authenticated           the same as a visitor, unless they are an editor
--          editor                  a signed-in user whose app_metadata.role = 'editor'
--                                  (set server-side only): read, add, change and delete
--                                  categories and products, upload images to their own folder
-- Assumes: the secure baseline (SG-20261211-01) is applied, so nothing is granted
--          automatically and every grant below is explicit. public.hire_categories,
--          public.hire_products and the hire-images bucket do not exist yet.
-- Changed from the first draft:
--   1. no "create schema private" or "revoke all on schema private". The baseline
--      made the schema, and the revoke would remove the access signed-in users
--      need for policy helpers such as private.is_server_side();
--   2. visitors and non-editors see a product only while its category is
--      published too, so putting a category back to draft hides everything in it
--      (before, its products stayed public and the site linked them to a 404);
--   3. policy names shortened to Postgres's 63-character limit (one was 64 and
--      would have been cut short without warning).
-- Rollback: supabase/rollbacks/02_hire_catalogue.rollback.sql
-- Dry run:  supabase/dryruns/02_hire_catalogue.dryrun.sql


-- ---------------------------------------------------------------- categories

create table public.hire_categories (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique
                  check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name            text not null check (char_length(btrim(name)) between 1 and 60),
  summary         text check (summary is null or char_length(summary) <= 220),
  intro           text check (intro is null or char_length(intro) <= 1200),
  image_url       text check (image_url is null or image_url ~ '^https://'),
  image_alt       text check (image_alt is null or char_length(image_alt) <= 220),
  sort_order      integer not null default 0,
  status          text not null default 'draft' check (status in ('draft', 'published')),
  seo_title       text check (seo_title is null or char_length(seo_title) <= 80),
  seo_description text check (seo_description is null or char_length(seo_description) <= 220),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.hire_categories enable row level security;

create index hire_categories_created_by_idx on public.hire_categories (created_by);

-- ------------------------------------------------------------------ products
-- specs:      [{"label": "Operating weight", "value": "1,580 kg"}, ...]
-- images:     [{"url": "https://...", "alt": "..."}, ...]   first image is the main one
-- suited_for: {"Extension footings", "Driveways"}
-- price_from: free text such as "From £85 a day". Leave null to show no price.

create table public.hire_products (
  id               uuid primary key default gen_random_uuid(),
  category_id      uuid not null references public.hire_categories (id) on delete restrict,
  slug             text not null unique
                   check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 90),
  title            text not null check (char_length(btrim(title)) between 1 and 120),
  make             text check (make is null or char_length(make) <= 60),
  model            text check (model is null or char_length(model) <= 60),
  summary          text check (summary is null or char_length(summary) <= 320),
  description_html text not null default '' check (char_length(description_html) <= 100000),
  specs            jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(specs) = 'array' and jsonb_array_length(specs) <= 40),
  suited_for       text[] not null default '{}'::text[]
                   check (coalesce(array_length(suited_for, 1), 0) <= 20),
  images           jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 12),
  price_from       text check (price_from is null or char_length(price_from) <= 60),
  featured         boolean not null default false,
  sort_order       integer not null default 0,
  status           text not null default 'draft' check (status in ('draft', 'published')),
  seo_title        text check (seo_title is null or char_length(seo_title) <= 80),
  seo_description  text check (seo_description is null or char_length(seo_description) <= 220),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.hire_products enable row level security;

create index hire_products_category_idx on public.hire_products (category_id, sort_order) where status = 'published';
create index hire_products_category_id_idx on public.hire_products (category_id);
create index hire_products_created_by_idx on public.hire_products (created_by);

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

create trigger hire_categories_set_updated_at
  before update on public.hire_categories
  for each row execute function private.set_updated_at();

create trigger hire_products_set_updated_at
  before update on public.hire_products
  for each row execute function private.set_updated_at();

-- -------------------------------------------------------------------- grants
-- Start from nothing, then grant exactly what each role needs.

revoke all on public.hire_categories from public, anon, authenticated;
revoke all on public.hire_products from public, anon, authenticated;

-- Visitors get the public columns only (not created_by or created_at).
grant select (
  id, slug, name, summary, intro, image_url, image_alt, sort_order, status, seo_title, seo_description, updated_at
) on public.hire_categories to anon;
grant select, insert, update, delete on public.hire_categories to authenticated;
grant all on public.hire_categories to service_role;

grant select (
  id, category_id, slug, title, make, model, summary, description_html, specs, suited_for, images,
  price_from, featured, sort_order, status, seo_title, seo_description, updated_at
) on public.hire_products to anon;
grant select, insert, update, delete on public.hire_products to authenticated;
grant all on public.hire_products to service_role;

-- ------------------------------------------------------------------ policies
-- Editor check: role comes from app_metadata, which users cannot edit themselves.
-- A product counts as published only while its category is published too.
-- Policy names stay within Postgres's 63-character limit.

create policy "Visitors read published hire categories"
  on public.hire_categories for select to anon
  using (status = 'published');

create policy "Users read published hire categories, editors read all"
  on public.hire_categories for select to authenticated
  using (
    status = 'published'
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Editors add hire categories"
  on public.hire_categories for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors change hire categories"
  on public.hire_categories for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors delete hire categories"
  on public.hire_categories for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Visitors read published hire products in published categories"
  on public.hire_products for select to anon
  using (
    status = 'published'
    and exists (
      select 1 from public.hire_categories c
      where c.id = hire_products.category_id and c.status = 'published'
    )
  );

create policy "Users read published hire products, editors read all"
  on public.hire_products for select to authenticated
  using (
    (
      status = 'published'
      and exists (
        select 1 from public.hire_categories c
        where c.id = hire_products.category_id and c.status = 'published'
      )
    )
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Editors add hire products"
  on public.hire_products for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors change hire products"
  on public.hire_products for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors delete hire products"
  on public.hire_products for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

-- ------------------------------------------------------------------- storage
-- Equipment photos are genuinely public, so the bucket is public: files are
-- served by URL without a SELECT policy. Uploads are limited to editors, to a
-- folder named after their own user id, to images, and to 5 MB.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hire-images', 'hire-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Hire editors list their own images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'hire-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Hire editors upload to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'hire-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Hire editors replace their own images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'hire-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  )
  with check (
    bucket_id = 'hire-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Hire editors delete their own images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'hire-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );
  -- ===== end of migration body

  -- Structure
  v_check := v_check || ' | rls cats=' || (select relrowsecurity from pg_class where oid = 'public.hire_categories'::regclass)
    || ' products=' || (select relrowsecurity from pg_class where oid = 'public.hire_products'::regclass);
  v_check := v_check || ' policies hire=' || (select count(*) from pg_policies where schemaname = 'public' and tablename like 'hire_%')
    || ' blog=' || (select count(*) from pg_policies where schemaname = 'public' and tablename like 'blog_%')
    || ' storage_hire=' || (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'Hire editors%')
    || ' storage_to_anon=' || (select count(*) from pg_policies where schemaname = 'storage' and 'anon' = any(roles))
    || ' longest_name=' || (select max(octet_length(policyname)) from pg_policies where schemaname in ('public', 'storage'));
  v_check := v_check || ' bucket=' || coalesce((select public::text || '/' || file_size_limit::text || '/' || array_to_string(allowed_mime_types, ',')
                                                  from storage.buckets where id = 'hire-images'), 'none');
  v_check := v_check || ' auth_private_usage=' || has_schema_privilege('authenticated', 'private', 'USAGE');
  v_check := v_check || ' set_updated_at_exec anon=' || has_function_privilege('anon', 'private.set_updated_at()', 'EXECUTE')
    || ' auth=' || has_function_privilege('authenticated', 'private.set_updated_at()', 'EXECUTE');
  v_check := v_check || ' blog_trigger=' || (select count(*) from pg_trigger where tgname = 'blog_posts_set_updated_at');
  v_check := v_check || ' anon_grants cat_created_by=' || has_column_privilege('anon', 'public.hire_categories', 'created_by', 'SELECT')
    || ' prod_created_by=' || has_column_privilege('anon', 'public.hire_products', 'created_by', 'SELECT')
    || ' prod_insert=' || has_table_privilege('anon', 'public.hire_products', 'INSERT')
    || ' cat_insert=' || has_table_privilege('anon', 'public.hire_categories', 'INSERT');
  v_check := v_check || ' service_role products=' || has_table_privilege('service_role', 'public.hire_products', 'SELECT,INSERT,UPDATE,DELETE');

  -- TEST rows, created as the migration role (no JWT, so created_by is null)
  insert into public.hire_categories (slug, name, status, updated_at)
    values ('test-cat-published', 'TEST published category', 'published', '2000-01-01') returning id into v_cat_pub;
  insert into public.hire_categories (slug, name, status, updated_at)
    values ('test-cat-draft', 'TEST draft category', 'draft', '2000-01-01') returning id into v_cat_draft;
  insert into public.hire_products (category_id, slug, title, status)
    values (v_cat_pub, 'test-published', 'TEST published', 'published') returning id into v_prod_pub;
  insert into public.hire_products (category_id, slug, title, status, updated_at)
    values (v_cat_pub, 'test-draft', 'TEST draft', 'draft', '2000-01-01') returning id into v_prod_draft;
  insert into public.hire_products (category_id, slug, title, status)
    values (v_cat_draft, 'test-in-draft-category', 'TEST in draft category', 'published') returning id into v_prod_hidden;

  -- As a visitor (anon): 1 category, 1 product (not the draft, not the one in a draft category)
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(id) into v_n from public.hire_categories;
  v_check := v_check || ' | anon cats=' || v_n;
  select count(id) into v_n from public.hire_products;
  v_check := v_check || ' products=' || v_n;
  select count(id) into v_n from public.hire_products where id = v_prod_hidden;
  v_check := v_check || ' in_draft_cat=' || v_n;
  begin
    perform created_by from public.hire_products limit 1;
    v_check := v_check || ' prod_created_by=READABLE';
  exception when insufficient_privilege then
    v_check := v_check || ' prod_created_by=denied';
  end;
  begin
    perform created_by from public.hire_categories limit 1;
    v_check := v_check || ' cat_created_by=READABLE';
  exception when insufficient_privilege then
    v_check := v_check || ' cat_created_by=denied';
  end;
  begin
    insert into public.hire_products (category_id, slug, title) values (v_cat_pub, 'test-anon', 'TEST anon');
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
  select count(id) into v_n from public.hire_categories;
  v_check := v_check || ' | user cats=' || v_n;
  select count(id) into v_n from public.hire_products;
  v_check := v_check || ' products=' || v_n;
  begin
    insert into public.hire_products (category_id, slug, title, created_by) values (v_cat_pub, 'test-user', 'TEST user', null);
    v_check := v_check || ' insert=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' insert=denied';
  end;
  update public.hire_products set title = 'TEST changed by user' where id = v_prod_pub;
  get diagnostics v_n = row_count;
  v_check := v_check || ' update=' || v_n;
  delete from public.hire_products where id = v_prod_pub;
  get diagnostics v_n = row_count;
  v_check := v_check || ' delete=' || v_n;
  begin
    insert into public.hire_categories (slug, name, created_by) values ('test-user-cat', 'TEST user category', null);
    v_check := v_check || ' cat_insert=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' cat_insert=denied';
  end;
  update public.hire_categories set name = 'TEST changed by user' where id = v_cat_pub;
  get diagnostics v_n = row_count;
  v_check := v_check || ' cat_update=' || v_n;
  -- A user who sets role=editor in their own user_metadata must not become an editor
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated',
    'user_metadata', json_build_object('role', 'editor'))::text, true);
  select count(id) into v_n from public.hire_products;
  v_check := v_check || ' user_metadata_editor products=' || v_n;
  execute 'set local role postgres';

  -- As an editor: sees everything, can add, change and delete
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000000b', 'role', 'authenticated',
    'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  select count(id) into v_n from public.hire_categories;
  v_check := v_check || ' | editor cats=' || v_n;
  select count(id) into v_n from public.hire_products;
  v_check := v_check || ' products=' || v_n;
  insert into public.hire_products (category_id, slug, title, created_by) values (v_cat_draft, 'test-editor', 'TEST editor', null);
  v_check := v_check || ' insert=ok';
  update public.hire_products set title = 'TEST draft edited' where id = v_prod_draft;
  get diagnostics v_n = row_count;
  v_check := v_check || ' update=' || v_n;
  delete from public.hire_products where id = v_prod_hidden;
  get diagnostics v_n = row_count;
  v_check := v_check || ' delete=' || v_n;
  insert into public.hire_categories (slug, name, created_by) values ('test-editor-cat', 'TEST editor category', null);
  v_check := v_check || ' cat_insert=ok';
  update public.hire_categories set name = 'TEST draft category edited' where id = v_cat_draft;
  get diagnostics v_n = row_count;
  v_check := v_check || ' cat_update=' || v_n;
  begin
    delete from public.hire_categories where id = v_cat_pub;
    v_check := v_check || ' cat_delete_with_products=ALLOWED';
  exception when foreign_key_violation then
    v_check := v_check || ' cat_delete_with_products=blocked';
  end;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  select updated_at into v_ts from public.hire_products where id = v_prod_draft;
  v_check := v_check || ' | stamped product=' || (v_ts > timestamptz '2000-01-02');
  select updated_at into v_ts from public.hire_categories where id = v_cat_draft;
  v_check := v_check || ' category=' || (v_ts > timestamptz '2000-01-02');

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'buckets',   (select count(*) from storage.buckets)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261211-03 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
