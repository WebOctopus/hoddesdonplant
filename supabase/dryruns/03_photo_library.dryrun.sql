-- DRY-RUN-ONLY_SG-20261211-05.sql : changes nothing. Runs the whole migration
-- inside one block that always ends in an exception, so it all rolls back.
-- Then tests it as a visitor, test-a (signed in, not an editor) and test-b
-- (signed in, editor claims), with TEST rows rolled back with everything else.
-- Send the whole file as ONE query.
set local statement_timeout = '60s';
do $dry$
declare
  v_before jsonb;
  v_after  jsonb;
  v_check  text := '';
  v_n      int;
  v_a      uuid := 'a0df46d0-a4cb-404a-9207-4e25a734d767';
  v_b      uuid := '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310';
  v_row_a  uuid;
  v_row_b  uuid;
  v_by     uuid;
  v_ts     timestamptz;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'tables',   (select count(*) from pg_tables where schemaname = 'public'),
    'policies', (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'hire_storage', (select string_agg(policyname, ', ' order by policyname) from pg_policies where schemaname = 'storage' and policyname like 'Hire%'),
    'rows', (select count(*) from public.hire_categories) + (select count(*) from public.hire_products) + (select count(*) from public.blog_posts)
  ) into v_before;

  -- ===== migration body (unchanged except the set lock_timeout line, done above)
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
  -- ===== end of migration body

  -- Structure and grants
  v_check := v_check || ' | rls=' || (select relrowsecurity from pg_class where oid = 'public.hire_media'::regclass)
    || ' media_policies=' || (select count(*) from pg_policies where schemaname = 'public' and tablename = 'hire_media')
    || ' storage_hire=' || (select string_agg(policyname, ', ' order by policyname) from pg_policies where schemaname = 'storage' and policyname like 'Hire%')
    || ' new_delete_rule_has_folder_check=' || (select pg_get_expr(polqual, polrelid) like '%foldername%' from pg_policy where polname = 'Hire editors delete images')
    || ' trigger=' || (select count(*) from pg_trigger where tgname = 'hire_media_set_updated_at');
  v_check := v_check || ' | anon select=' || has_table_privilege('anon', 'public.hire_media', 'SELECT')
    || ' insert=' || has_table_privilege('anon', 'public.hire_media', 'INSERT')
    || ' | auth insert(path)=' || has_column_privilege('authenticated', 'public.hire_media', 'path', 'INSERT')
    || ' insert(uploaded_by)=' || has_column_privilege('authenticated', 'public.hire_media', 'uploaded_by', 'INSERT')
    || ' update(alt)=' || has_column_privilege('authenticated', 'public.hire_media', 'alt', 'UPDATE')
    || ' update(path)=' || has_column_privilege('authenticated', 'public.hire_media', 'path', 'UPDATE')
    || ' service_role=' || has_table_privilege('service_role', 'public.hire_media', 'SELECT,INSERT,UPDATE,DELETE');

  -- TEST row uploaded by test-a, created as the migration role
  insert into public.hire_media (path, file_name, alt, uploaded_by, updated_at)
    values (v_a || '/1-test-a.webp', 'TEST-a.jpg', 'TEST photo A', v_a, '2000-01-01') returning id into v_row_a;

  -- Visitor: no access at all
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    select count(*) into v_n from public.hire_media;
    v_check := v_check || ' | anon read=ALLOWED(' || v_n || ')';
  exception when insufficient_privilege then
    v_check := v_check || ' | anon read=denied';
  end;
  execute 'set local role postgres';

  -- test-a, signed in but not an editor
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_a, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email'))::text, true);
  select count(*) into v_n from public.hire_media;
  v_check := v_check || ' | test-a sees=' || v_n;
  begin
    insert into public.hire_media (path, file_name) values (v_a || '/2-test-a.webp', 'TEST-a2.jpg');
    v_check := v_check || ' add=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' add=denied';
  end;
  update public.hire_media set alt = 'changed by test-a' where id = v_row_a;
  get diagnostics v_n = row_count;
  v_check := v_check || ' change=' || v_n;
  delete from public.hire_media where id = v_row_a;
  get diagnostics v_n = row_count;
  v_check := v_check || ' remove=' || v_n;
  execute 'set local role postgres';

  -- test-b with editor claims
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_b, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  select count(*) into v_n from public.hire_media;
  v_check := v_check || ' | editor sees=' || v_n;
  insert into public.hire_media (path, file_name, alt) values (v_b || '/1-test-b.webp', 'TEST-b.jpg', 'TEST photo B')
    returning id, uploaded_by into v_row_b, v_by;
  v_check := v_check || ' add_own=ok uploaded_by_is_b=' || (v_by = v_b);
  begin
    insert into public.hire_media (path, file_name) values (v_a || '/3-test.webp', 'TEST-c.jpg');
    v_check := v_check || ' add_into_other_folder=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' add_into_other_folder=denied';
  end;
  begin
    insert into public.hire_media (path, file_name) values (v_b || '/4-test.webp', 'test-B.JPG');
    v_check := v_check || ' same_name_other_case=ALLOWED';
  exception when unique_violation then
    v_check := v_check || ' same_name_other_case=blocked';
  end;
  begin
    insert into public.hire_media (path, file_name) values (v_b || '/5-test.webp', 'bad|name.jpg');
    v_check := v_check || ' pipe_in_name=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' pipe_in_name=blocked';
  end;
  begin
    insert into public.hire_media (path, file_name, uploaded_by) values (v_b || '/6-test.webp', 'TEST-d.jpg', v_a);
    v_check := v_check || ' set_uploaded_by=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' set_uploaded_by=denied';
  end;
  update public.hire_media set alt = 'TEST changed by editor', file_name = 'TEST-a-renamed.jpg' where id = v_row_a;
  get diagnostics v_n = row_count;
  v_check := v_check || ' change_others=' || v_n;
  begin
    update public.hire_media set path = v_b || '/moved.webp' where id = v_row_a;
    v_check := v_check || ' change_path=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' change_path=denied';
  end;
  delete from public.hire_media where id = v_row_a;
  get diagnostics v_n = row_count;
  v_check := v_check || ' remove_others=' || v_n;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  select updated_at into v_ts from public.hire_media where id = v_row_b;
  v_check := v_check || ' | remaining=' || (select count(*) from public.hire_media);

  select jsonb_build_object(
    'tables',   (select count(*) from pg_tables where schemaname = 'public'),
    'policies', (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'rows', (select count(*) from public.hire_categories) + (select count(*) from public.hire_products) + (select count(*) from public.blog_posts)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261211-05 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
