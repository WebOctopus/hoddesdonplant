-- DRY-RUN-ONLY_SG-20261217-01.sql : changes nothing. Runs the whole migration
-- (supabase/migrations/20261217131259_hero_slides.sql) inside one block that always ends in an
-- exception, so it all rolls back. Send the whole file as ONE query.
-- Checks, with clearly fake TEST rows that roll back too:
--   the table has row level security on, and each role has exactly the grants it needs;
--   an editor (test-b) adds images from their own folder, changes focus, order and
--   status, and removes them; a file in someone else's folder, a file name with a
--   space, an unknown focus, and changing the file or the uploader are all refused;
--   a signed-in non-editor (test-a) cannot add, change or remove, and sees only
--   published images;
--   a visitor sees only published images, public columns only, and cannot write;
--   every existing table, rule and storage rule is unchanged.
set local statement_timeout = '60s';
do $dry$
declare
  v_before jsonb;
  v_after  jsonb;
  v_check  text := '';
  v_n      bigint;
  v_m      bigint;
  v_a      uuid := 'a0df46d0-a4cb-404a-9207-4e25a734d767';  -- test-a, not an editor
  v_b      uuid := '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310';  -- test-b, editor
  v_one    uuid;
  v_two    uuid;
  v_text   text;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'public_tables',    (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'hero_slides'),
    'public_policies',  (select count(*) from pg_policies where schemaname = 'public' and tablename <> 'hero_slides'),
    'storage_policies', (select count(*) from pg_policies where schemaname = 'storage'),
    'private_functions',(select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'),
    'categories',       (select count(*) from public.hire_categories),
    'products',         (select count(*) from public.hire_products),
    'photos',           (select count(*) from public.hire_media),
    'users',            (select count(*) from auth.users)
  ) into v_before;

  -- ===== migration body (supabase/migrations/20261217131259_hero_slides.sql), unchanged except the lock_timeout line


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

  -- ===== end of migration body

  -- Structure and grants
  v_check := v_check || ' rls on=' || (select relrowsecurity from pg_class where oid = 'public.hero_slides'::regclass)
    || ' policies=' || (select count(*) from pg_policies where schemaname = 'public' and tablename = 'hero_slides')
    || ' | anon reads path=' || has_column_privilege('anon', 'public.hero_slides', 'path', 'SELECT')
    || ' anon reads uploaded_by=' || has_column_privilege('anon', 'public.hero_slides', 'uploaded_by', 'SELECT')
    || ' anon reads created_at=' || has_column_privilege('anon', 'public.hero_slides', 'created_at', 'SELECT')
    || ' anon writes=' || (has_any_column_privilege('anon', 'public.hero_slides', 'INSERT') or has_any_column_privilege('anon', 'public.hero_slides', 'UPDATE') or has_table_privilege('anon', 'public.hero_slides', 'DELETE') or has_table_privilege('anon', 'public.hero_slides', 'TRUNCATE'))
    || ' | signed-in sets uploaded_by=' || has_column_privilege('authenticated', 'public.hero_slides', 'uploaded_by', 'INSERT')
    || ' changes path=' || has_column_privilege('authenticated', 'public.hero_slides', 'path', 'UPDATE')
    || ' changes focus=' || has_column_privilege('authenticated', 'public.hero_slides', 'focus', 'UPDATE')
    || ' truncates=' || has_table_privilege('authenticated', 'public.hero_slides', 'TRUNCATE');

  -- test-b, editor
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_b, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  insert into public.hero_slides (path, path_small, sort_order)
    values (v_b::text || '/TEST-dryrun-wide.webp', v_b::text || '/TEST-dryrun-small.webp', 10) returning id into v_one;
  insert into public.hero_slides (path, focus, sort_order, status)
    values (v_b::text || '/TEST-dryrun-two.webp', 'centre', 20, 'draft') returning id into v_two;
  select focus || '/' || status || '/uploader is test-b=' || (uploaded_by = v_b) into v_text from public.hero_slides where id = v_one;
  v_check := v_check || ' | editor adds two; first defaults=' || v_text;
  begin
    insert into public.hero_slides (path) values (v_a::text || '/TEST-dryrun-other.webp');
    v_check := v_check || ' other_folder=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' other_folder=blocked';
  end;
  begin
    insert into public.hero_slides (path, path_small) values (v_b::text || '/TEST-dryrun-three.webp', v_a::text || '/TEST-dryrun-other-small.webp');
    v_check := v_check || ' small_in_other_folder=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' small_in_other_folder=blocked';
  end;
  begin
    insert into public.hero_slides (path) values (v_b::text || '/TEST dryrun space.webp');
    v_check := v_check || ' name_with_space=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' name_with_space=blocked';
  end;
  begin
    insert into public.hero_slides (path, focus) values (v_b::text || '/TEST-dryrun-four.webp', 'top');
    v_check := v_check || ' unknown_focus=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' unknown_focus=blocked';
  end;
  begin
    insert into public.hero_slides (path) values (v_b::text || '/TEST-dryrun-wide.webp');
    v_check := v_check || ' same_file_twice=ALLOWED';
  exception when unique_violation then
    v_check := v_check || ' same_file_twice=blocked';
  end;
  begin
    execute 'insert into public.hero_slides (path, uploaded_by) values (' || quote_literal(v_b::text || '/TEST-dryrun-five.webp') || ', ' || quote_literal(v_a) || ')';
    v_check := v_check || ' set_uploader=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' set_uploader=blocked';
  end;
  begin
    execute 'update public.hero_slides set path = ' || quote_literal(v_b::text || '/TEST-dryrun-swapped.webp') || ' where id = ' || quote_literal(v_one);
    v_check := v_check || ' change_file=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' change_file=blocked';
  end;
  update public.hero_slides set focus = 'left', sort_order = 30, status = 'draft' where id = v_one;
  get diagnostics v_n = row_count;
  update public.hero_slides set status = 'published' where id = v_one;
  get diagnostics v_m = row_count;
  v_check := v_check || ' changes focus, order, status=' || v_n || ' and back=' || v_m;
  select count(*) into v_n from public.hero_slides;
  v_check := v_check || ' sees=' || v_n || '/2';
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- test-a, signed in but not an editor
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_a, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email'))::text, true);
  begin
    insert into public.hero_slides (path) values (v_a::text || '/TEST-dryrun-a.webp');
    v_check := v_check || ' | test-a adds=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' | test-a adds=blocked';
  end;
  update public.hero_slides set status = 'draft' where id = v_one;
  get diagnostics v_n = row_count;
  delete from public.hero_slides where id in (v_one, v_two);
  get diagnostics v_m = row_count;
  v_check := v_check || ' changes=' || v_n || ' removes=' || v_m;
  select count(*) into v_n from public.hero_slides;
  v_check := v_check || ' sees=' || v_n || '/2 (the published one)';
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Visitor
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into v_n from public.hero_slides;
  select path_small into v_text from public.hero_slides where id = v_one;
  v_check := v_check || ' | visitor sees=' || v_n || '/2 (the published one) reads the phone copy=' || (v_text like '%TEST-dryrun-small.webp');
  begin
    execute 'select uploaded_by from public.hero_slides limit 1';
    v_check := v_check || ' reads uploader=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' reads uploader=blocked';
  end;
  begin
    execute 'insert into public.hero_slides (path) values (' || quote_literal(v_a::text || '/TEST-dryrun-anon.webp') || ')';
    v_check := v_check || ' adds=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' adds=blocked';
  end;
  begin
    execute 'delete from public.hero_slides';
    v_check := v_check || ' removes=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' removes=blocked';
  end;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- test-b removes both TEST images
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_b, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  delete from public.hero_slides where id in (v_one, v_two);
  get diagnostics v_n = row_count;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);
  v_check := v_check || ' | editor removes=' || v_n || ' rows left=' || (select count(*) from public.hero_slides);

  select jsonb_build_object(
    'public_tables',    (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'hero_slides'),
    'public_policies',  (select count(*) from pg_policies where schemaname = 'public' and tablename <> 'hero_slides'),
    'storage_policies', (select count(*) from pg_policies where schemaname = 'storage'),
    'private_functions',(select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'),
    'categories',       (select count(*) from public.hire_categories),
    'products',         (select count(*) from public.hire_products),
    'photos',           (select count(*) from public.hire_media),
    'users',            (select count(*) from auth.users)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261217-01 unchanged=% before=% after=% checks:%', (v_before = v_after), v_before, v_after, v_check;
end $dry$;
