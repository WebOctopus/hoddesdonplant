-- Rollback for SG-20261214-01 (Enquiries and booking requests).
-- Removes the enquiries table and its clean-up. Every enquiry saved in it is lost,
-- although each one was also emailed to the business. In a live project, snapshot
-- public.enquiries into the backup schema first (REFERENCE A17).
--
-- The website keeps working without it: the form handler skips saving when the
-- table is missing and still sends the emails.

set lock_timeout = '5s';

drop table if exists public.enquiries;
drop function if exists private.prune_old_enquiries();
