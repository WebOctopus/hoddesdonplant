-- Rollback for draft 01 (blog tables, policies and storage rules).
-- Destroys every blog post and category. In a live project, snapshot both tables
-- into the backup schema first.
-- The blog-images bucket and its files are left in place: empty and delete the
-- bucket from the dashboard (Storage) if it is no longer wanted.

set lock_timeout = '5s';

drop policy if exists "Blog editors delete their own images" on storage.objects;
drop policy if exists "Blog editors replace their own images" on storage.objects;
drop policy if exists "Blog editors upload to their own folder" on storage.objects;
drop policy if exists "Blog editors list their own images" on storage.objects;

drop table if exists public.blog_posts;
drop table if exists public.blog_categories;

-- private.set_updated_at() is shared with the hire catalogue (draft 02).
-- Drop it only if draft 02 is not applied or has been rolled back first:
-- drop function if exists private.set_updated_at();
