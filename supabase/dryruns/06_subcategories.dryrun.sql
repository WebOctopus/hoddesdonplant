-- DRY-RUN-ONLY_SG-20261216-01.sql : changes nothing. Runs the whole migration
-- (supabase/migrations/20261216142407_subcategories.sql) inside one block that always ends in an
-- exception, so it all rolls back. Send the whole file as ONE query.
-- Checks, with clearly fake TEST categories and TEST equipment that roll back too:
--   the new column, its grants, and exactly what a visitor can reach in the private schema;
--   an editor (test-b) groups categories; a third level, a category inside itself and
--   deleting a main category that still has subcategories are all refused;
--   a signed-in non-editor (test-a) cannot regroup anything;
--   a visitor sees a subcategory and its equipment only while the subcategory AND its
--   main category are published;
--   a main category and its subcategories can be deleted together;
--   the existing categories and equipment are unchanged, and a visitor sees the same
--   ones before and after.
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
  v_group  uuid;
  v_sub    uuid;
  v_leaf   uuid;
  v_prod   uuid;
  v_seen   uuid;
  v_vis_before text;
  v_vis_after  text;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'policies',   (select count(*) from pg_policies where schemaname = 'public'),
    'functions',  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'),
    'categories', (select count(*) from public.hire_categories),
    'categories_hash', (select md5(string_agg(id::text || slug || status || coalesce(updated_at::text, ''), ',' order by id)) from public.hire_categories),
    'products',   (select count(*) from public.hire_products),
    'products_hash', (select md5(string_agg(id::text || title || status || category_id::text || coalesce(updated_at::text, ''), ',' order by id)) from public.hire_products)
  ) into v_before;

  -- What a visitor can see before the change
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select (select count(*) from public.hire_categories) || ' categories, ' || (select count(*) from public.hire_products) || ' products' into v_vis_before;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- ===== migration body (supabase/migrations/20261216142407_subcategories.sql), unchanged except the lock_timeout line

  -- ---------------------------------------------------------------- the column

  alter table public.hire_categories
    add column parent_id uuid references public.hire_categories (id);

  alter table public.hire_categories
    add constraint hire_categories_parent_not_self check (parent_id is null or parent_id <> id);

  create index hire_categories_parent_id_idx on public.hire_categories (parent_id);

  -- Visitors read categories through column grants: add the new one.
  -- Editors (authenticated) and service_role already have table-wide grants.
  grant select (parent_id) on public.hire_categories to anon;

  -- ------------------------------------------------------------ two levels only
  -- HC001: the chosen main category is itself a subcategory.
  -- HC002: this category has subcategories of its own, so it cannot go inside another.
  -- Runs as the person saving. Only editors and the server can save, and both see every row.

  create function private.hire_categories_check_parent()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
  as $body$
  begin
    if new.parent_id is null then
      return new;
    end if;
    if exists (select 1 from public.hire_categories p where p.id = new.parent_id and p.parent_id is not null) then
      raise exception 'A subcategory cannot have subcategories of its own.' using errcode = 'HC001';
    end if;
    if exists (select 1 from public.hire_categories c where c.parent_id = new.id) then
      raise exception 'A category with subcategories cannot go inside another category.' using errcode = 'HC002';
    end if;
    return new;
  end;
  $body$;

  revoke all on function private.hire_categories_check_parent() from public, anon, authenticated;

  create trigger hire_categories_check_parent
    before insert or update of parent_id on public.hire_categories
    for each row execute function private.hire_categories_check_parent();

  -- ------------------------------------------- is the main category published?
  -- SECURITY DEFINER so the rules below can ask about another row of the same table
  -- without recursion. No caller check: the answer is public (a published category is
  -- readable by everyone) and it returns nothing but true or false.

  create function private.hire_category_is_published(category_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
  as $body$
    select exists (
      select 1 from public.hire_categories c
      where c.id = category_id and c.status = 'published'
    );
  $body$;

  revoke all on function private.hire_category_is_published(uuid) from public, anon, authenticated;
  grant execute on function private.hire_category_is_published(uuid) to anon, authenticated, service_role;
  grant usage on schema private to anon;

  -- ------------------------------------------------------------------ policies
  -- A subcategory counts as published only while its main category is published too.
  -- The equipment rules are not changed: they already need the equipment's category to
  -- be readable by the person asking, so they follow these.

  alter policy "Visitors read published hire categories"
    on public.hire_categories
    using (
      status = 'published'
      and (parent_id is null or private.hire_category_is_published(parent_id))
    );

  alter policy "Users read published hire categories, editors read all"
    on public.hire_categories
    using (
      (
        status = 'published'
        and (parent_id is null or private.hire_category_is_published(parent_id))
      )
      or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
    );

  -- ===== end of migration body

  -- Column, grants, and what a visitor can reach in the private schema
  v_check := v_check || ' anon reads parent_id=' || has_column_privilege('anon', 'public.hire_categories', 'parent_id', 'SELECT')
    || ' anon still not created_by=' || (not has_column_privilege('anon', 'public.hire_categories', 'created_by', 'SELECT'))
    || ' anon cannot write parent_id=' || (not has_column_privilege('anon', 'public.hire_categories', 'parent_id', 'UPDATE'))
    || ' editor role writes parent_id=' || has_column_privilege('authenticated', 'public.hire_categories', 'parent_id', 'UPDATE')
    || ' | anon may run in private=' || coalesce((select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and has_function_privilege('anon', p.oid, 'EXECUTE')), 'nothing')
    || ' | tables in private=' || (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind in ('r', 'v', 'm', 'p'))
    || ' anon in backup=' || has_schema_privilege('anon', 'backup', 'USAGE')
    || ' | existing categories with a parent=' || (select count(*) from public.hire_categories where parent_id is not null);

  -- TEST rows (as the migration role): a draft main category, a published subcategory
  -- with published equipment, and a published category on its own.
  insert into public.hire_categories (slug, name, summary) values ('test-dryrun-main', 'TEST main', 'TEST') returning id into v_group;
  insert into public.hire_categories (slug, name, summary, status, parent_id) values ('test-dryrun-sub', 'TEST sub', 'TEST', 'published', v_group) returning id into v_sub;
  insert into public.hire_categories (slug, name, summary, status) values ('test-dryrun-leaf', 'TEST leaf', 'TEST', 'published') returning id into v_leaf;
  insert into public.hire_products (category_id, slug, title, summary, status) values (v_sub, 'test-dryrun-product', 'TEST product', 'TEST summary', 'published') returning id into v_prod;

  -- test-b, editor: regroups, and the rules hold
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_b, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  update public.hire_categories set parent_id = v_leaf where id = v_sub;
  get diagnostics v_n = row_count;
  update public.hire_categories set parent_id = v_group where id = v_sub;
  get diagnostics v_m = row_count;
  v_check := v_check || ' | editor moves sub=' || v_n || ' and back=' || v_m;
  begin
    update public.hire_categories set parent_id = v_leaf where id = v_group;
    v_check := v_check || ' main_with_subs_into_another=ALLOWED';
  exception when sqlstate 'HC002' then
    v_check := v_check || ' main_with_subs_into_another=blocked(HC002)';
  end;
  begin
    insert into public.hire_categories (slug, name, parent_id) values ('test-dryrun-third', 'TEST third level', v_sub);
    v_check := v_check || ' third_level=ALLOWED';
  exception when sqlstate 'HC001' then
    v_check := v_check || ' third_level=blocked(HC001)';
  end;
  begin
    update public.hire_categories set parent_id = v_sub where id = v_sub;
    v_check := v_check || ' inside_itself=ALLOWED';
  exception when check_violation or sqlstate 'HC001' or sqlstate 'HC002' then
    v_check := v_check || ' inside_itself=blocked';
  end;
  begin
    delete from public.hire_categories where id = v_group;
    v_check := v_check || ' delete_main_with_subs=ALLOWED';
  exception when foreign_key_violation then
    v_check := v_check || ' delete_main_with_subs=blocked';
  end;
  select count(*) into v_n from public.hire_categories where id in (v_group, v_sub, v_leaf);
  select count(*) into v_m from public.hire_products where id = v_prod;
  v_check := v_check || ' editor sees test categories=' || v_n || '/3 equipment=' || v_m || '/1';
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- test-a, not an editor: cannot regroup, sees what a visitor sees
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_a, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email'))::text, true);
  update public.hire_categories set parent_id = null where id = v_sub;
  get diagnostics v_n = row_count;
  select count(*) into v_m from public.hire_categories where id in (v_group, v_sub, v_leaf);
  v_check := v_check || ' | test-a regroups=' || v_n || ' sees test categories=' || v_m || '/3 (only the leaf)';
  select count(*) into v_m from public.hire_products where id = v_prod;
  v_check := v_check || ' equipment=' || v_m;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Visitor: the main category is a draft, so its published subcategory and equipment are hidden
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into v_n from public.hire_categories where id in (v_group, v_sub, v_leaf);
  select count(*) into v_m from public.hire_products where id = v_prod;
  v_check := v_check || ' | visitor, main is a draft: categories=' || v_n || '/3 (only the leaf) equipment=' || v_m;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Main category published: everything shows
  update public.hire_categories set status = 'published' where id = v_group;
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into v_n from public.hire_categories where id in (v_group, v_sub, v_leaf);
  select count(*) into v_m from public.hire_products where id = v_prod;
  select parent_id into v_seen from public.hire_categories where id = v_sub;
  v_check := v_check || ' | visitor, main published: categories=' || v_n || '/3 equipment=' || v_m || ' reads the grouping=' || (v_seen = v_group);
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Subcategory back to draft: its equipment goes
  update public.hire_categories set status = 'draft' where id = v_sub;
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select count(*) into v_n from public.hire_categories where id in (v_group, v_sub, v_leaf);
  select count(*) into v_m from public.hire_products where id = v_prod;
  v_check := v_check || ' | visitor, sub is a draft: categories=' || v_n || '/3 equipment=' || v_m;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- A main category and its subcategories can be deleted in one request
  delete from public.hire_products where id = v_prod;
  delete from public.hire_categories where id in (v_group, v_sub);
  get diagnostics v_n = row_count;
  delete from public.hire_categories where id = v_leaf;
  v_check := v_check || ' | main and sub deleted together=' || v_n;

  -- What a visitor can see after the change: the same as before
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select (select count(*) from public.hire_categories) || ' categories, ' || (select count(*) from public.hire_products) || ' products' into v_vis_after;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);
  v_check := v_check || ' | visitor saw before: ' || v_vis_before || '; after: ' || v_vis_after;

  select jsonb_build_object(
    'policies',   (select count(*) from pg_policies where schemaname = 'public'),
    'functions',  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'),
    'categories', (select count(*) from public.hire_categories),
    'categories_hash', (select md5(string_agg(id::text || slug || status || coalesce(updated_at::text, ''), ',' order by id)) from public.hire_categories),
    'products',   (select count(*) from public.hire_products),
    'products_hash', (select md5(string_agg(id::text || title || status || category_id::text || coalesce(updated_at::text, ''), ',' order by id)) from public.hire_products)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261216-01 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
