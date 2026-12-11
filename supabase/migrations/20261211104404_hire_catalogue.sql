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

set lock_timeout = '5s';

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
