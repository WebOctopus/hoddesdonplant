-- Rollback for draft 02 (hire catalogue tables, policies and storage rules).
-- Destroys every hire category and product. In a live project, snapshot both
-- tables into the backup schema first.
-- The hire-images bucket and its files are left in place: empty and delete the
-- bucket from the dashboard (Storage) if it is no longer wanted.

set lock_timeout = '5s';

drop policy if exists "Hire editors delete their own images" on storage.objects;
drop policy if exists "Hire editors replace their own images" on storage.objects;
drop policy if exists "Hire editors upload to their own folder" on storage.objects;
drop policy if exists "Hire editors list their own images" on storage.objects;

drop table if exists public.hire_products;
drop table if exists public.hire_categories;

-- private.set_updated_at() is shared with the blog (draft 01).
-- Drop it only if draft 01 is not applied or has been rolled back first:
-- drop function if exists private.set_updated_at();
