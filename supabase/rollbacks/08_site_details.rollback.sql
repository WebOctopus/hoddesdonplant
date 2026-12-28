-- Rollback for SG-20261228-01 (About us text and contact details).
-- The website falls back to the details built into the code. Destructive: any
-- changes the client has saved are lost, so in a live project copy
-- public.site_details into the backup schema first.

set lock_timeout = '5s';

drop table if exists public.site_details;
