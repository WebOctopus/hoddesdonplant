-- SG-20261228-01  About us text and contact details, Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  public.site_details, a table that can only ever hold one row: the About us
--        text, phone numbers, address, map search and social media addresses.
-- Why:   The client wants to change these herself in the editor (/admin/about).
-- Who can do what after this migration:
--          anon and signed-in users  read it (all of it is shown on the website)
--          editor                    app_metadata.role = 'editor': changes it
--          nobody                    adds or deletes a row through the API
-- Social media columns accept only https addresses on that network's own site.
-- Assumes: private.set_updated_at() exists; public.site_details does not.
-- Rollback: supabase/rollbacks/08_site_details.rollback.sql
-- Dry run:  supabase/dryruns/08_site_details.dryrun.sql

set lock_timeout = '5s';

create table public.site_details (
  id                smallint primary key default 1 check (id = 1),
  about_intro       text not null check (char_length(about_intro) between 1 and 300),
  about_html        text not null check (char_length(about_html) between 1 and 20000),
  phone             text not null check (phone ~ '^\+?[0-9][0-9 ]{8,20}[0-9]$'),
  phone_other       text check (phone_other ~ '^\+?[0-9][0-9 ]{8,20}[0-9]$'),
  phone_other_label text check (char_length(phone_other_label) between 1 and 30),
  address_street    text not null check (char_length(address_street) between 1 and 120),
  address_town      text not null check (char_length(address_town) between 1 and 60),
  address_county    text not null check (char_length(address_county) between 1 and 60),
  address_postcode  text not null check (address_postcode ~ '^[A-Z]{1,2}[0-9][0-9A-Z]? [0-9][A-Z]{2}$'),
  map_search        text check (char_length(map_search) between 1 and 200),
  facebook_url      text check (facebook_url ~ '^https://([a-z0-9-]+\.)*(facebook\.com|fb\.com)/[^[:space:]"<>]+$' and char_length(facebook_url) <= 300),
  instagram_url     text check (instagram_url ~ '^https://([a-z0-9-]+\.)*(instagram\.com)/[^[:space:]"<>]+$' and char_length(instagram_url) <= 300),
  linkedin_url      text check (linkedin_url ~ '^https://([a-z0-9-]+\.)*(linkedin\.com)/[^[:space:]"<>]+$' and char_length(linkedin_url) <= 300),
  youtube_url       text check (youtube_url ~ '^https://([a-z0-9-]+\.)*(youtube\.com|youtu\.be)/[^[:space:]"<>]+$' and char_length(youtube_url) <= 300),
  tiktok_url        text check (tiktok_url ~ '^https://([a-z0-9-]+\.)*(tiktok\.com)/[^[:space:]"<>]+$' and char_length(tiktok_url) <= 300),
  x_url             text check (x_url ~ '^https://([a-z0-9-]+\.)*(x\.com|twitter\.com)/[^[:space:]"<>]+$' and char_length(x_url) <= 300),
  updated_at        timestamptz not null default now()
);

alter table public.site_details enable row level security;

create trigger site_details_set_updated_at
  before update on public.site_details
  for each row execute function private.set_updated_at();

-- The one row: the About us text the client supplied on 28 December 2026, word for
-- word, and the contact details the website already shows.
insert into public.site_details
  (about_intro, about_html, phone, address_street, address_town, address_county, address_postcode, facebook_url)
values (
  'A family-run hire depot that has been part of Hoddesdon since 1976.',
  $about$<p>In 1976, forward thinking entrepreneur Gerry Butler launched Hoddesdon Plant Hire - creating a renowned plant and tool hire company serving Hoddesdon alongside the surrounding home counties and North London. His pledge was to create a family-run business which would remain true to its core value of prioritising customer service.</p><p>Over fifty years later and despite the industry evolving, our commitment to delivering the highest standard of customer care remains the same - never losing sight of those who rely on us.</p><p>And, as the construction industry has evolved and modernised, Hoddesdon Plant Hire has continued to grow over five-generations as a family business and is now led by Gerry’s daughter, Annette.</p><p>From humble beginnings, Hoddesdon Plant Hire has transformed beyond recognition to the modern day - offering a vast range of plant and tool hire from diggers and dumpers, hydraulic breakers, garden machinery and an extensive range of small tools.</p><p>And if it’s not on our site, get in touch and we will do our best to help you.</p><p>Fifty years on and today’s pledge remains the same - Hoddesdon Plant Hire continues to run on traditional values with the key principle of customer care remaining throughout.</p>$about$,
  '01992 443161',
  'Unit 21, Pindar Road',
  'Hoddesdon',
  'Hertfordshire',
  'EN11 0DE',
  'https://www.facebook.com/HoddesdonPlantHire/'
);

-- Nobody signed in can add or delete the row; editors can only change it.
revoke all on public.site_details from public, anon, authenticated;
grant select on public.site_details to anon, authenticated;
grant update (about_intro, about_html, phone, phone_other, phone_other_label, address_street, address_town,
  address_county, address_postcode, map_search, facebook_url, instagram_url, linkedin_url, youtube_url,
  tiktok_url, x_url) on public.site_details to authenticated;
grant all on public.site_details to service_role;

-- Everything in this table is shown on the public website.
create policy "Anyone reads the site details"
  on public.site_details for select to anon, authenticated
  using (true);

create policy "Editors change the site details"
  on public.site_details for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');
