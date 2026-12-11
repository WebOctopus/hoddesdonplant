-- DRY-RUN-ONLY_SG-20261211-01.sql : changes nothing. Runs the whole migration
-- inside one block that always ends in an exception, so it all rolls back.
-- Send the whole file as ONE query.
set local statement_timeout = '60s';
do $dry$
declare
  v_before jsonb;
  v_after  jsonb;
  v_check  text := '';
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'auto_grants', (select count(*) from pg_default_acl d
                      join pg_namespace n on n.oid = d.defaclnamespace
                      cross join lateral aclexplode(d.defaclacl) a
                      join pg_roles g on g.oid = a.grantee
                     where n.nspname = 'public'
                       and d.defaclrole = (select oid from pg_roles where rolname = 'postgres')
                       and g.rolname in ('anon', 'authenticated', 'service_role'))
  ) into v_before;

  -- ===== migration body (unchanged except the set lock_timeout line, done above)
-- SG-20261211-01  Secure baseline (REFERENCE F1), Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build
--
-- What:  The guardian's tested secure baseline, unchanged apart from the
--        project ref filled in, plus one addition at the end (section 8).
-- Why:   Supabase currently grants every new table, sequence and function in
--        public to anon, authenticated and service_role automatically (36
--        default grants). After this, nothing is reachable through the API
--        until a migration grants it on purpose.
-- Affects: no tables or users (the project is empty). Replaces Supabase's
--        ensure_rls event trigger with the guardian's version, which does the
--        same job from the private schema.
-- Addition (section 8, not part of the tested F1): revokes EXECUTE on
--        Supabase's original public.rls_auto_enable(). Once ensure_rls points
--        at private.rls_auto_enable() nothing uses it, and the security advisor
--        flags it because anon and signed-in users can call it.
-- Rollback: supabase/rollbacks/00_secure_baseline.rollback.sql
-- Dry run:  supabase/dryruns/00_secure_baseline.dryrun.sql

-- =============================================================================
-- SECURE BASELINE for a new Supabase project
-- Apply once, as the project's first migration, while `public` is still empty.
-- Project ref filled in on the last line: keldfmxlrujiufucpmnn.
-- Safe to run again (every statement is idempotent).
--
-- 1. Nothing new in `public` is reachable through the API until a migration
--    grants it: no automatic table, sequence or function grants to anon,
--    authenticated or service_role.
-- 2. Schemas: `private` for helpers and internal tables (never exposed through
--    the Data API) and `backup` for snapshots (no API role can reach it).
-- 3. RLS is switched on automatically for every new table in `public`.
-- 4. New functions in `public` lose the EXECUTE that Postgres gives everyone
--    (PUBLIC) by default.
-- 5. New or replaced views in `public` run as the caller (security_invoker),
--    so they can never bypass RLS.
-- 6. private.is_server_side(): true for the service role, cron jobs, the SQL
--    editor and migrations; false for anon and signed-in users.
-- 7. A marker naming the project, so a connection check can prove which
--    project it is talking to.
--
-- Covers objects created by the `postgres` role (migrations, SQL editor, MCP).
-- Tested on PostgreSQL 16 with a Supabase role shim, 9 October 2026.
-- =============================================================================


-- 1. No automatic grants ------------------------------------------------------
alter default privileges for role postgres in schema public
  revoke all on tables    from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
-- PUBLIC's EXECUTE on new functions is a global Postgres default that a
-- per-schema "revoke ... from public" cannot remove (tested). Section 4
-- removes it from each new function in public instead.

-- 2. Schemas -------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;
alter default privileges for role postgres in schema private
  revoke all on functions from anon, authenticated, service_role;

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated, service_role;

-- 3. RLS on every new table in public ------------------------------------------
create or replace function private.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
      and schema_name = 'public'
  loop
    begin
      execute format('alter table if exists %s enable row level security', cmd.object_identity);
    exception when others then
      raise warning 'rls_auto_enable: could not enable RLS on %: %', cmd.object_identity, sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function private.rls_auto_enable() from public, anon, authenticated, service_role;

drop event trigger if exists ensure_rls;
create event trigger ensure_rls
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function private.rls_auto_enable();

-- 4. New functions in public are not executable by everyone --------------------
-- Runs at the end of each CREATE FUNCTION / CREATE PROCEDURE, so the migration's
-- own "grant execute ... to authenticated" (which comes after) still applies.
-- Functions created by extensions are left alone.
create or replace function private.revoke_public_execute()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE FUNCTION', 'CREATE PROCEDURE')
      and object_type in ('function', 'procedure')
      and schema_name = 'public'
      and not in_extension
  loop
    begin
      execute format('revoke execute on %s %s from public', cmd.object_type, cmd.object_identity);
    exception when others then
      raise warning 'revoke_public_execute: could not revoke on %: %', cmd.object_identity, sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function private.revoke_public_execute() from public, anon, authenticated, service_role;

drop event trigger if exists ensure_no_public_execute;
create event trigger ensure_no_public_execute
  on ddl_command_end
  when tag in ('CREATE FUNCTION', 'CREATE PROCEDURE')
  execute function private.revoke_public_execute();

-- 5. Views in public run as the caller -----------------------------------------
create or replace function private.views_security_invoker()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
    where command_tag = 'CREATE VIEW'
      and object_type = 'view'
      and schema_name = 'public'
  loop
    begin
      execute format('alter view %s set (security_invoker = true)', cmd.object_identity);
    exception when others then
      raise warning 'views_security_invoker: could not set security_invoker on %: %', cmd.object_identity, sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on function private.views_security_invoker() from public, anon, authenticated, service_role;

drop event trigger if exists ensure_view_security_invoker;
create event trigger ensure_view_security_invoker
  on ddl_command_end
  when tag in ('CREATE VIEW')
  execute function private.views_security_invoker();

-- 6. Who is calling? -------------------------------------------------------------
-- No JWT claims at all = not an API request (cron, SQL editor, migrations, a
-- trigger fired by one of those). Claims present = an API request; only the
-- service role counts as server side.
create or replace function private.is_server_side()
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is null then true
    else coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
  end
$$;
revoke all on function private.is_server_side() from public, anon;
grant execute on function private.is_server_side() to authenticated, service_role;

-- 7. Project marker and notes ------------------------------------------------------
comment on schema backup  is 'Snapshots taken by migrations before destructive changes. Each table has a delete-by date in its comment.';
comment on schema private is 'guardian:keldfmxlrujiufucpmnn | Helpers and internal tables. Never add this schema to the Data API exposed schemas.';

-- 8. Supabase's original RLS function is no longer used -------------------------
-- (Hoddesdon addition, not part of the tested F1.) ensure_rls now calls
-- private.rls_auto_enable(). The old public function stays in place but can no
-- longer be called through the API.
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

  -- ===== end of migration body

  -- B16 after the change
  v_check := v_check || ' | B16 auto_grants=' || (select count(*) from pg_default_acl d
                      join pg_namespace n on n.oid = d.defaclnamespace
                      cross join lateral aclexplode(d.defaclacl) a
                      join pg_roles g on g.oid = a.grantee
                     where n.nspname = 'public'
                       and d.defaclrole = (select oid from pg_roles where rolname = 'postgres')
                       and g.rolname in ('anon', 'authenticated', 'service_role'));
  v_check := v_check || ' triggers=' || coalesce((select string_agg(evtname || ':' || evtenabled::text || '->' || evtfoid::regproc::text, ',' order by evtname)
                      from pg_event_trigger
                     where evtname in ('ensure_rls', 'ensure_no_public_execute', 'ensure_view_security_invoker')), 'none');
  v_check := v_check || ' schemas=' || (select count(*) from pg_namespace where nspname in ('private', 'backup'));
  v_check := v_check || ' marker=' || coalesce((select obj_description(oid, 'pg_namespace') from pg_namespace where nspname = 'private'), 'none');

  -- Probes, all rolled back: a new table, function and view behave as the baseline promises
  create table public.dryrun_probe_t (id int);
  create function public.dryrun_probe_f() returns int language sql as 'select 1';
  create view public.dryrun_probe_v as select 1 as x;
  v_check := v_check || ' | probe_table rls=' || (select relrowsecurity from pg_class where oid = 'public.dryrun_probe_t'::regclass)
    || ' anon_select=' || has_table_privilege('anon', 'public.dryrun_probe_t', 'SELECT')
    || ' auth_select=' || has_table_privilege('authenticated', 'public.dryrun_probe_t', 'SELECT')
    || ' service_select=' || has_table_privilege('service_role', 'public.dryrun_probe_t', 'SELECT');
  v_check := v_check || ' | probe_fn anon_exec=' || has_function_privilege('anon', 'public.dryrun_probe_f()', 'EXECUTE')
    || ' auth_exec=' || has_function_privilege('authenticated', 'public.dryrun_probe_f()', 'EXECUTE');
  v_check := v_check || ' | probe_view opts=' || coalesce((select array_to_string(reloptions, ',') from pg_class where oid = 'public.dryrun_probe_v'::regclass), 'none')
    || ' anon_select=' || has_table_privilege('anon', 'public.dryrun_probe_v', 'SELECT');
  v_check := v_check || ' | old_rls_fn anon_exec=' || has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
    || ' auth_exec=' || has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE');
  v_check := v_check || ' | is_server_side no_claims=' || private.is_server_side();
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
  v_check := v_check || ' as_authenticated=' || private.is_server_side();
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  v_check := v_check || ' as_service_role=' || private.is_server_side();
  perform set_config('request.jwt.claims', '', true);
  v_check := v_check || ' | anon_usage_private=' || has_schema_privilege('anon', 'private', 'USAGE')
    || ' anon_usage_backup=' || has_schema_privilege('anon', 'backup', 'USAGE')
    || ' auth_usage_backup=' || has_schema_privilege('authenticated', 'backup', 'USAGE');

  drop view public.dryrun_probe_v;
  drop function public.dryrun_probe_f();
  drop table public.dryrun_probe_t;

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private'))
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261211-01 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
