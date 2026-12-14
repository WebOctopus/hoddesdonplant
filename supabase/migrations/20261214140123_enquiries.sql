-- SG-20261214-01  Enquiries and booking requests, Hoddesdon Plant Hire
-- Project: Hoddesdon Plant Hire (keldfmxlrujiufucpmnn)   Stage: build   Access model: public site
--
-- What:  public.enquiries, one row for each enquiry or booking request sent through the
--        website's forms, so editors can see and follow them up at /admin/enquiries:
--          kind          'enquiry' (contact form) or 'booking' (request to book)
--          status        new, contacted, booked or closed; set by editors
--          name, phone, email, message, subject, equipment, start_date, hire_length,
--          delivery, job_location
--                        what the visitor typed, with the same limits as the form
--          product_id    the equipment, when the website could confirm it from the catalogue
--          page_path     the page the form was sent from, such as /hire/dumpers/9-ton-dumper
--          email_sent    whether the email to the business went out (null until known)
--          notes         the team's own notes; never shown to the customer
--        Old rows are removed automatically: each time a new enquiry is saved, any older
--        than 12 months are deleted (private.prune_old_enquiries), as the privacy notice says.
-- Why:   Enquiries existed only as emails. Editors asked to see them in the editor and
--        track which have been dealt with.
-- Who can do what after this migration:
--          anon (any visitor)      nothing: cannot read, add, change or delete
--          authenticated           nothing, unless an editor
--          editor                  a signed-in user whose app_metadata.role = 'editor':
--                                  read every enquiry, change only its status and notes,
--                                  and delete it
--          service_role            adds enquiries. Used only by the website's form handler
--                                  (src/pages/api/enquiry.ts) on the server, with a Supabase
--                                  secret key kept in Netlify. Nothing in the browser can add one.
-- Personal data: this table holds visitors' names, phone numbers and email addresses.
-- Assumes: SG-20261211-01 to -05 are applied; public.enquiries does not exist yet.
-- Rollback: supabase/rollbacks/04_enquiries.rollback.sql
-- Dry run:  supabase/dryruns/04_enquiries.dryrun.sql

set lock_timeout = '5s';

-- ----------------------------------------------------------------- the table

create table public.enquiries (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('enquiry', 'booking')),
  status        text not null default 'new' check (status in ('new', 'contacted', 'booked', 'closed')),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  phone         text not null check (char_length(btrim(phone)) between 1 and 40),
  email         text not null check (char_length(email) between 3 and 200 and email like '%_@_%'),
  message       text check (message is null or char_length(message) <= 4000),
  subject       text check (subject is null or char_length(subject) <= 160),
  equipment     text check (equipment is null or char_length(equipment) <= 200),
  product_id    uuid references public.hire_products (id) on delete set null,
  start_date    date,
  hire_length   text check (hire_length is null or char_length(hire_length) <= 40),
  delivery      text check (delivery is null or char_length(delivery) <= 60),
  job_location  text check (job_location is null or char_length(job_location) <= 120),
  page_path     text check (page_path is null or (char_length(page_path) <= 300 and page_path like '/%')),
  email_sent    boolean,
  notes         text check (notes is null or char_length(notes) <= 4000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.enquiries enable row level security;

create index enquiries_created_at_idx on public.enquiries (created_at desc);
create index enquiries_status_idx on public.enquiries (status);
create index enquiries_product_id_idx on public.enquiries (product_id);

create trigger enquiries_set_updated_at
  before update on public.enquiries
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------- retention
-- Runs after each new enquiry is saved, as the role that saved it (the website's
-- server code). Not callable through the API.

create function private.prune_old_enquiries()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.enquiries where created_at < now() - interval '12 months';
  return null;
end;
$$;

revoke all on function private.prune_old_enquiries() from public, anon, authenticated;

create trigger enquiries_prune_old
  after insert on public.enquiries
  for each statement execute function private.prune_old_enquiries();

-- -------------------------------------------------------------------- grants
-- Editors may change only the status and their notes. What the customer sent,
-- and when, is never changed after it arrives.

revoke all on public.enquiries from public, anon, authenticated;
grant select, delete on public.enquiries to authenticated;
grant update (status, notes) on public.enquiries to authenticated;
grant all on public.enquiries to service_role;

-- ------------------------------------------------------------------ policies
-- Editor check: role comes from app_metadata, which users cannot edit themselves.
-- No insert policy: only the server adds enquiries, and service_role needs none.

create policy "Editors read enquiries"
  on public.enquiries for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors update enquiry status and notes"
  on public.enquiries for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');

create policy "Editors delete enquiries"
  on public.enquiries for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'editor');
