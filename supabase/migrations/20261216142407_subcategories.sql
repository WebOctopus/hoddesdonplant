-- SG-20261216-01  Subcategories for the hire catalogue, Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  Lets a hire category sit inside another one, two levels deep:
--          main category  (Plant Hire, Tool Hire)
--            subcategory  (Diggers, Dumpers, Gardening ...)   <- equipment goes here
--          public.hire_categories.parent_id         the main category a subcategory is in;
--                                                   empty for a main category
--          private.hire_categories_check_parent()   trigger: keeps it to two levels
--          private.hire_category_is_published(uuid) lets the "who may read" rules look up
--                                                   whether the main category is published
-- Why:   The client wants "Plant Hire" and "Tool Hire" as the main headings, with
--        subcategories under each and the equipment inside the subcategories.
-- Who can do what after this migration (changes only):
--          anon (any visitor)      reads a subcategory only while it AND its main category
--                                  are published. Equipment follows automatically: its own
--                                  rule already needs its category to be readable, so a
--                                  draft main category hides its subcategories and every
--                                  piece of equipment in them.
--          authenticated           the same as a visitor, unless they are an editor
--          editor                  as before, and may set or clear parent_id (the table-wide
--                                  grants already cover a new column)
-- Access widened, on purpose and no further:
--          anon gets USAGE on schema private and EXECUTE on exactly one function there,
--          private.hire_category_is_published(uuid). It answers one question, "is this
--          category published?", which is public anyway. A rule on hire_categories cannot
--          read hire_categories itself (Postgres stops with 42P17, infinite recursion), so
--          the look-up has to go through a SECURITY DEFINER helper. Every other function in
--          private stays closed to anon (each has its own grants), and private holds no tables.
--          The private schema is not exposed through the Data API.
-- Existing data: both categories (mini-diggers, dumpers) stay main categories with
--          parent_id empty, so nothing on the website changes until an editor groups them.
-- Deleting: a main category that still has subcategories cannot be deleted (the foreign
--          key refuses), the same as a category that still has equipment. NO ACTION rather
--          than RESTRICT, so a main category and all its subcategories can be deleted in
--          one request.
-- Deploy order: apply this first, then deploy the website code that reads parent_id.
-- Rollback: supabase/rollbacks/06_subcategories.rollback.sql
-- Dry run:  supabase/dryruns/06_subcategories.dryrun.sql

set lock_timeout = '5s';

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
