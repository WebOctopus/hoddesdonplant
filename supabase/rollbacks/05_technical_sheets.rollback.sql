-- Rollback for SG-20261215-01 (technical sheets).
--
-- Deploy the code WITHOUT technical sheets first: the website reads the datasheet
-- columns, so dropping them while that code is live breaks every equipment page.
--
-- Files and the bucket are not removed by SQL (never change storage tables
-- directly). Afterwards, empty and delete the hire-documents bucket in the
-- dashboard (Storage); visitors' links to the PDFs stop working at that point.

set lock_timeout = '5s';

drop policy if exists "Hire editors see technical sheets" on storage.objects;
drop policy if exists "Hire editors upload technical sheets to their own folder" on storage.objects;
drop policy if exists "Hire editors remove technical sheets" on storage.objects;

revoke select (datasheet_path, datasheet_name, datasheet_size) on public.hire_products from anon;

alter table public.hire_products
  drop constraint if exists hire_products_datasheet_complete,
  drop constraint if exists hire_products_datasheet_size_check,
  drop constraint if exists hire_products_datasheet_name_check,
  drop constraint if exists hire_products_datasheet_path_check,
  drop column if exists datasheet_size,
  drop column if exists datasheet_name,
  drop column if exists datasheet_path;
