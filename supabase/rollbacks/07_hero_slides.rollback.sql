-- Rollback for SG-20261217-01 (home page slider images).
--
-- Deploy the code WITHOUT the slider first if you want a clean log. It is not
-- required: with the table gone the home page falls back to its built-in photo.
--
-- Destructive: forgets which images are in the slider, their order and focus.
-- The image files themselves stay in the hire-images bucket. In a live project,
-- snapshot public.hero_slides into the backup schema first.

set lock_timeout = '5s';

drop table if exists public.hero_slides;
