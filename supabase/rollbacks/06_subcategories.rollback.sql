-- Rollback for SG-20261216-01 (subcategories).
--
-- Deploy the code WITHOUT subcategories first: the website and the editor read
-- parent_id, so dropping it while that code is live empties the hire pages.
--
-- Destructive: dropping parent_id forgets which main category each subcategory is
-- in. Every category becomes a main category again. Nothing else is lost.

set lock_timeout = '5s';

alter policy "Visitors read published hire categories"
  on public.hire_categories
  using (status = 'published');

alter policy "Users read published hire categories, editors read all"
  on public.hire_categories
  using (
    status = 'published'
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

drop trigger if exists hire_categories_check_parent on public.hire_categories;
drop function if exists private.hire_categories_check_parent();
drop function if exists private.hire_category_is_published(uuid);
revoke usage on schema private from anon;

revoke select (parent_id) on public.hire_categories from anon;

alter table public.hire_categories
  drop constraint if exists hire_categories_parent_not_self,
  drop column if exists parent_id;
