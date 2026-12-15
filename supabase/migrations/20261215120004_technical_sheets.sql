-- SG-20261215-01  Technical sheets (PDF) for equipment, Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  Each piece of equipment can have one PDF technical sheet, explaining how the
--        machine works, for visitors to view or download on its page.
--          public.hire_products gains three columns, all empty or all filled:
--            datasheet_path   where the PDF sits in the hire-documents bucket
--                             (<uploader id>/<name>.pdf)
--            datasheet_name   the file name shown, and used when it is downloaded
--            datasheet_size   its size in bytes, shown as "PDF, 1.2 MB"
--          storage bucket hire-documents: public, PDFs only, up to 20 MB each.
-- Why:   The client will supply manufacturers' technical sheets for their machines.
-- Who can do what after this migration:
--          anon (any visitor)      reads the three new columns, like the other public
--                                  columns of hire_products, and opens a PDF by its address.
--                                  Cannot list, add, change or remove files.
--          editor                  uploads PDFs to a folder named after their own user id;
--                                  sees and removes any PDF in the bucket (so one editor can
--                                  replace a sheet another uploaded). Files are never
--                                  overwritten: a new upload gets a new name.
--          everyone else           nothing new.
-- Existing rows: unchanged. The new columns start empty for all 14 pieces of equipment.
-- Assumes: SG-20261211-03 (hire catalogue) is applied; the hire-documents bucket and the
--          datasheet columns do not exist yet.
-- Order: apply this BEFORE deploying the code that reads the new columns, or equipment
--        pages fail to load.
-- Rollback: supabase/rollbacks/05_technical_sheets.rollback.sql
-- Dry run:  supabase/dryruns/05_technical_sheets.dryrun.sql

set lock_timeout = '5s';

-- ---------------------------------------------------------------- the columns

alter table public.hire_products
  add column datasheet_path text,
  add column datasheet_name text,
  add column datasheet_size integer;

alter table public.hire_products
  add constraint hire_products_datasheet_path_check
    check (datasheet_path is null or datasheet_path ~ '^[0-9a-f-]{36}/[a-z0-9][a-z0-9-]{0,100}\.pdf$'),
  add constraint hire_products_datasheet_name_check
    check (datasheet_name is null or char_length(btrim(datasheet_name)) between 1 and 160),
  add constraint hire_products_datasheet_size_check
    check (datasheet_size is null or datasheet_size between 1 and 20971520),
  add constraint hire_products_datasheet_complete
    check ((datasheet_path is null) = (datasheet_name is null) and (datasheet_path is null) = (datasheet_size is null));

-- Visitors read published equipment through column grants: add the new ones.
-- Editors (authenticated) and service_role already have table-wide grants.
grant select (datasheet_path, datasheet_name, datasheet_size) on public.hire_products to anon;

-- -------------------------------------------------------------------- storage
-- Technical sheets are public documents, so the bucket is public: files are served
-- by address without a SELECT policy, and visitors cannot list them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hire-documents', 'hire-documents', true, 20971520, array['application/pdf'])
on conflict (id) do nothing;

create policy "Hire editors see technical sheets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'hire-documents'
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Hire editors upload technical sheets to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'hire-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

create policy "Hire editors remove technical sheets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'hire-documents'
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );
