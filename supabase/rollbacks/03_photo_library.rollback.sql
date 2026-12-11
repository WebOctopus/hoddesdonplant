-- Rollback for SG-20261211-05 (Photos library).
-- Removes the library list. The photo files themselves stay in the hire-images
-- bucket and equipment that uses them keeps working. In a live project, snapshot
-- public.hire_media into the backup schema first.

set lock_timeout = '5s';

-- Storage: back to editors deleting only files in their own folder.
drop policy if exists "Hire editors delete images" on storage.objects;

create policy "Hire editors delete their own images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'hire-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor'
  );

drop table if exists public.hire_media;
