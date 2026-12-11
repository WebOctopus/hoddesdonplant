-- Rollback for SG-20261211-01 (secure baseline), Hoddesdon Plant Hire (keldfmxlrujiufucpmnn).
-- Use only if the baseline breaks something. It needs its own change ID.
-- Roll back any later migrations that use the private schema first (the blog
-- and hire catalogue drafts do): "drop schema" below refuses while anything is in it.
--
-- This puts back Supabase's automatic grants, which makes new objects in public
-- reachable through the API again. It deliberately does NOT give anon and
-- signed-in users EXECUTE on public.rls_auto_enable() again: nothing needs it,
-- and Postgres runs event-trigger functions without checking EXECUTE.

set lock_timeout = '5s';

-- 1. Supabase's original RLS trigger, as it was
drop event trigger if exists ensure_rls;
create event trigger ensure_rls
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();

-- 2. The two triggers the baseline added
drop event trigger if exists ensure_no_public_execute;
drop event trigger if exists ensure_view_security_invoker;

-- 3. The baseline's helpers
drop function if exists private.rls_auto_enable();
drop function if exists private.revoke_public_execute();
drop function if exists private.views_security_invoker();
drop function if exists private.is_server_side();

-- 4. Supabase's automatic grants, as they were
alter default privileges for role postgres in schema public
  grant all on tables    to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on functions to anon, authenticated, service_role;

-- 5. The two schemas (refuses if anything is still in them)
drop schema if exists backup;
drop schema if exists private;
