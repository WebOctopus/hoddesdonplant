-- DRY-RUN-ONLY_SG-20261215-01.sql : changes nothing. Runs the whole migration
-- (supabase/migrations/20261215120004_technical_sheets.sql) inside one block that always ends in an
-- exception, so it all rolls back. Send the whole file as ONE query.
-- Checks, with a clearly fake TEST category and TEST equipment that roll back too:
--   the bucket (public, PDFs only, 20 MB) and its three storage rules;
--   the new columns and that visitors may read them;
--   an editor (test-b) adds a sheet; incomplete, badly named or too large ones are refused;
--   a signed-in non-editor (test-a) cannot change one; a visitor reads it only once the
--   equipment and its category are published; existing equipment is unchanged.
set local statement_timeout = '60s';
do $dry$
declare
  v_before jsonb;
  v_after  jsonb;
  v_check  text := '';
  v_n      bigint;
  v_a      uuid := 'a0df46d0-a4cb-404a-9207-4e25a734d767';  -- test-a, not an editor
  v_b      uuid := '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310';  -- test-b, editor
  v_cat    uuid;
  v_prod   uuid;
  v_path   text := '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310/m4abc-test-technical-sheet.pdf';
  v_name   text;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'buckets',   (select count(*) from storage.buckets),
    'products',  (select count(*) from public.hire_products),
    'products_hash', (select md5(string_agg(id::text || title || status || coalesce(updated_at::text, ''), ',' order by id)) from public.hire_products)
  ) into v_before;

  -- ===== migration body (supabase/migrations/20261215120004_technical_sheets.sql), unchanged except the lock_timeout line

  -- ---------------------------------------------------------------- the columns

  alter table public.hire_products
    add column datasheet_path text,
    add column datasheet_name text,
    add column datasheet_size integer;

  alter table public.hire_products
    add constraint hire_products_datasheet_path_check
      check (datasheet_path is null or datasheet_path ~ '^[0-9a-f-]{36}/[a-z0-9][a-z0-9-]{0,100}\.pdf$'),
    add constraint hire_products_datasheet_name_check
      check (datasheet_name is null or char_length(btrim(datasheet_name)) between 1 and 160),
    add constraint hire_products_datasheet_size_check
      check (datasheet_size is null or datasheet_size between 1 and 20971520),
    add constraint hire_products_datasheet_complete
      check ((datasheet_path is null) = (datasheet_name is null) and (datasheet_path is null) = (datasheet_size is null));

  -- Visitors read published equipment through column grants: add the new ones.
  -- Editors (authenticated) and service_role already have table-wide grants.
  grant select (datasheet_path, datasheet_name, datasheet_size) on public.hire_products to anon;

  -- -------------------------------------------------------------------- storage
  -- Technical sheets are public documents, so the bucket is public: files are served
  -- by address without a SELECT policy, and visitors cannot list them.

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('hire-documents', 'hire-documents', true, 20971520, array['application/pdf'])
  on conflict (id) do nothing;

  create policy "Hire editors see technical sheets"
    on storage.objects for select to authenticated
    using (
      bucket_id = 'hire-documents'
      and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
    );

  create policy "Hire editors upload technical sheets to their own folder"
    on storage.objects for insert to authenticated
    with check (
      bucket_id = 'hire-documents'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
    );

  create policy "Hire editors remove technical sheets"
    on storage.objects for delete to authenticated
    using (
      bucket_id = 'hire-documents'
      and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
    );

  -- ===== end of migration body

  -- Bucket, storage rules, columns and grants
  v_check := v_check || ' bucket=' || (select id || ' public=' || public || ' limit=' || file_size_limit || ' types=' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'hire-documents')
    || ' | storage rules=' || (select string_agg(policyname || ':' || cmd || ':' || array_to_string(roles, ','), ', ' order by policyname) from pg_policies where schemaname = 'storage' and (coalesce(qual, '') || coalesce(with_check, '')) like '%hire-documents%')
    || ' | anon reads path=' || has_column_privilege('anon', 'public.hire_products', 'datasheet_path', 'SELECT')
    || ' name=' || has_column_privilege('anon', 'public.hire_products', 'datasheet_name', 'SELECT')
    || ' size=' || has_column_privilege('anon', 'public.hire_products', 'datasheet_size', 'SELECT')
    || ' still not created_by=' || (not has_column_privilege('anon', 'public.hire_products', 'created_by', 'SELECT'))
    || ' | existing equipment with a sheet=' || (select count(*) from public.hire_products where datasheet_path is not null);

  -- TEST equipment in a draft TEST category (as the migration role)
  insert into public.hire_categories (slug, name) values ('test-dryrun-category', 'TEST category') returning id into v_cat;
  insert into public.hire_products (category_id, slug, title, summary, status) values (v_cat, 'test-dryrun-product', 'TEST product', 'TEST summary', 'published') returning id into v_prod;

  -- test-b, editor: adds a sheet, and bad ones are refused
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_b, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  update public.hire_products set datasheet_path = v_path, datasheet_name = 'TEST Kubota U10 technical sheet.pdf', datasheet_size = 1234567 where id = v_prod;
  get diagnostics v_n = row_count;
  v_check := v_check || ' | editor adds sheet=' || v_n;
  begin
    update public.hire_products set datasheet_name = null where id = v_prod;
    v_check := v_check || ' half_filled=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' half_filled=blocked';
  end;
  begin
    update public.hire_products set datasheet_path = '../../other-bucket/x.pdf' where id = v_prod;
    v_check := v_check || ' odd_path=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' odd_path=blocked';
  end;
  begin
    update public.hire_products set datasheet_path = '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310/sheet.exe' where id = v_prod;
    v_check := v_check || ' not_pdf=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' not_pdf=blocked';
  end;
  begin
    update public.hire_products set datasheet_size = 20971521 where id = v_prod;
    v_check := v_check || ' over_20mb=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' over_20mb=blocked';
  end;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- test-a, not an editor: cannot change it
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_a, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email'))::text, true);
  update public.hire_products set datasheet_path = null, datasheet_name = null, datasheet_size = null where id = v_prod;
  get diagnostics v_n = row_count;
  v_check := v_check || ' | test-a removes sheet=' || v_n;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Visitor: category still a draft, so the equipment and its sheet are hidden
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into v_n from public.hire_products where id = v_prod;
  v_check := v_check || ' | visitor, draft category sees=' || v_n;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  update public.hire_categories set status = 'published' where id = v_cat;
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select datasheet_name into v_name from public.hire_products where id = v_prod;
  v_check := v_check || ' published: visitor reads sheet=' || coalesce(v_name, 'nothing');
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  delete from public.hire_products where id = v_prod;
  delete from public.hire_categories where id = v_cat;

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'buckets',   (select count(*) from storage.buckets),
    'products',  (select count(*) from public.hire_products),
    'products_hash', (select md5(string_agg(id::text || title || status || coalesce(updated_at::text, ''), ',' order by id)) from public.hire_products)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261215-01 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
