-- SG-20261211-04  Make the test-b login an editor (test data), Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build
--
-- What:  Adds app_metadata.role = 'editor' to test-b@example.invalid, so /admin
--        (blog now, equipment editor next) can be tested with a real login.
-- Why not a migration: test logins exist only in this project. A rebuild from
--        supabase/migrations/ must not depend on them, so this is run once with
--        execute_sql after approval and kept here as the record.
-- Affects: one row in auth.users (test-b). No other user, table or policy.
-- After:  test-b must sign out and in again; app_metadata reaches the database
--        only when the login's token refreshes.
-- Rollback:
--   update auth.users set raw_app_meta_data = raw_app_meta_data - 'role'
--   where id = '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310' and email = 'test-b@example.invalid';

update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role": "editor"}'::jsonb
where id = '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310'
  and email = 'test-b@example.invalid';
