-- DRY-RUN-ONLY_SG-20261214-01.sql : changes nothing. Runs the whole migration
-- (supabase/migrations/20261214140123_enquiries.sql) inside one block that always ends in an exception,
-- so it all rolls back. Send the whole file as ONE query.
-- Checks, with clearly fake TEST rows that roll back with the rest:
--   structure, grants and that the clean-up function cannot be called through the API;
--   a visitor, a signed-in non-editor (test-a) and an editor (test-b) each try to read,
--   add, change and delete enquiries;
--   the server (service_role) adds them; one older than 12 months is removed when the
--   next arrives; deleting the equipment an enquiry names keeps the enquiry.
set local statement_timeout = '60s';
do $dry$
declare
  v_before jsonb;
  v_after  jsonb;
  v_check  text := '';
  v_n      bigint;
  v_a      uuid := 'a0df46d0-a4cb-404a-9207-4e25a734d767';  -- test-a, not an editor
  v_b      uuid := '0e8ee288-d1f9-4a3b-9ade-0dfe35a27310';  -- test-b, editor
  v_cat    uuid;
  v_prod   uuid;
  v_e1     uuid;
  v_e2     uuid;
  v_old    uuid;
  v_status text;
begin
  perform set_config('lock_timeout', '5s', true);

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'rows', (select count(*) from public.hire_categories) + (select count(*) from public.hire_products)
            + (select count(*) from public.hire_media) + (select count(*) from public.blog_posts)
  ) into v_before;

  -- ===== migration body (supabase/migrations/20261214140123_enquiries.sql), unchanged except the lock_timeout line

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

  -- ===== end of migration body

  -- Structure and grants
  v_check := v_check || ' rls=' || (select relrowsecurity from pg_class where oid = 'public.enquiries'::regclass)
    || ' policies=' || (select string_agg(policyname || ':' || cmd, ', ' order by policyname) from pg_policies where schemaname = 'public' and tablename = 'enquiries')
    || ' triggers=' || (select string_agg(tgname, ', ' order by tgname) from pg_trigger where tgrelid = 'public.enquiries'::regclass and not tgisinternal);
  v_check := v_check || ' | anon select=' || has_table_privilege('anon', 'public.enquiries', 'SELECT')
    || ' insert=' || has_table_privilege('anon', 'public.enquiries', 'INSERT')
    || ' | auth insert=' || has_table_privilege('authenticated', 'public.enquiries', 'INSERT')
    || ' update(status)=' || has_column_privilege('authenticated', 'public.enquiries', 'status', 'UPDATE')
    || ' update(notes)=' || has_column_privilege('authenticated', 'public.enquiries', 'notes', 'UPDATE')
    || ' update(name)=' || has_column_privilege('authenticated', 'public.enquiries', 'name', 'UPDATE')
    || ' update(email)=' || has_column_privilege('authenticated', 'public.enquiries', 'email', 'UPDATE')
    || ' | service_role=' || has_table_privilege('service_role', 'public.enquiries', 'SELECT,INSERT,UPDATE,DELETE')
    || ' | prune callable by anon=' || has_function_privilege('anon', 'private.prune_old_enquiries()', 'EXECUTE')
    || ' authenticated=' || has_function_privilege('authenticated', 'private.prune_old_enquiries()', 'EXECUTE');

  -- TEST equipment for the enquiry to name (as the migration role)
  insert into public.hire_categories (slug, name) values ('test-dryrun-category', 'TEST category') returning id into v_cat;
  insert into public.hire_products (category_id, slug, title) values (v_cat, 'test-dryrun-product', 'TEST product') returning id into v_prod;

  -- The website's server code: service_role adds enquiries
  execute 'set local role service_role';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  insert into public.enquiries (kind, name, phone, email, message, page_path)
    values ('enquiry', 'TEST Visitor', '01234 000000', 'test@example.invalid', 'TEST message', '/contact')
    returning id into v_e1;
  insert into public.enquiries (kind, name, phone, email, equipment, product_id, start_date, hire_length, job_location, page_path, email_sent)
    values ('booking', 'TEST Booker', '01234 000001', 'test2@example.invalid', 'TEST product', v_prod, '2027-01-04', 'Weekend', 'EN11 0DE', '/hire/test/test-dryrun-product', true)
    returning id into v_e2;
  select status into v_status from public.enquiries where id = v_e1;
  v_check := v_check || ' | server adds=2 default_status=' || v_status;
  begin
    insert into public.enquiries (kind, name, phone, email) values ('order', 'TEST', '1', 'a@b.c');
    v_check := v_check || ' bad_kind=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' bad_kind=blocked';
  end;
  begin
    insert into public.enquiries (kind, name, phone, email, page_path) values ('enquiry', 'TEST', '1', 'a@b.c', 'https://elsewhere.example/');
    v_check := v_check || ' outside_page_path=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' outside_page_path=blocked';
  end;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Visitor: nothing
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    select count(*) into v_n from public.enquiries;
    v_check := v_check || ' | anon read=ALLOWED(' || v_n || ')';
  exception when insufficient_privilege then
    v_check := v_check || ' | anon read=denied';
  end;
  begin
    insert into public.enquiries (kind, name, phone, email) values ('enquiry', 'TEST anon', '1', 'a@b.c');
    v_check := v_check || ' add=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' add=denied';
  end;
  execute 'set local role postgres';

  -- test-a, signed in but not an editor
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_a, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email'))::text, true);
  select count(*) into v_n from public.enquiries;
  v_check := v_check || ' | test-a sees=' || v_n;
  begin
    insert into public.enquiries (kind, name, phone, email) values ('enquiry', 'TEST a', '1', 'a@b.c');
    v_check := v_check || ' add=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' add=denied';
  end;
  update public.enquiries set status = 'closed' where id = v_e1;
  get diagnostics v_n = row_count;
  v_check := v_check || ' change=' || v_n;
  delete from public.enquiries where id = v_e1;
  get diagnostics v_n = row_count;
  v_check := v_check || ' remove=' || v_n;
  execute 'set local role postgres';

  -- test-b with editor claims
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', v_b, 'role', 'authenticated', 'app_metadata', json_build_object('provider', 'email', 'role', 'editor'))::text, true);
  select count(*) into v_n from public.enquiries;
  v_check := v_check || ' | editor sees=' || v_n;
  update public.enquiries set status = 'contacted', notes = 'TEST called back' where id = v_e1;
  get diagnostics v_n = row_count;
  v_check := v_check || ' status_and_notes=' || v_n;
  begin
    update public.enquiries set email = 'other@example.invalid' where id = v_e1;
    v_check := v_check || ' change_email=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' change_email=denied';
  end;
  begin
    update public.enquiries set status = 'archived' where id = v_e1;
    v_check := v_check || ' bad_status=ALLOWED';
  exception when check_violation then
    v_check := v_check || ' bad_status=blocked';
  end;
  begin
    insert into public.enquiries (kind, name, phone, email) values ('enquiry', 'TEST b', '1', 'a@b.c');
    v_check := v_check || ' add=ALLOWED';
  exception when insufficient_privilege then
    v_check := v_check || ' add=denied';
  end;
  delete from public.enquiries where id = v_e1;
  get diagnostics v_n = row_count;
  v_check := v_check || ' remove=' || v_n;
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);

  -- Deleting the equipment keeps the enquiry and clears the link
  delete from public.hire_products where id = v_prod;
  v_check := v_check || ' | after equipment deleted: enquiry kept=' || (select count(*) from public.enquiries where id = v_e2)
    || ' product_id=' || coalesce((select product_id::text from public.enquiries where id = v_e2), 'null')
    || ' equipment_text=' || (select equipment from public.enquiries where id = v_e2);

  -- Clean-up: make one enquiry 13 months old, then the server adds another
  update public.enquiries set created_at = now() - interval '13 months' where id = v_e2;
  v_old := v_e2;
  execute 'set local role service_role';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  insert into public.enquiries (kind, name, phone, email) values ('enquiry', 'TEST later', '1', 'later@example.invalid');
  execute 'set local role postgres';
  perform set_config('request.jwt.claims', '', true);
  v_check := v_check || ' | 13-month-old removed=' || (select count(*) = 0 from public.enquiries where id = v_old)
    || ' remaining=' || (select count(*) from public.enquiries);

  select jsonb_build_object(
    'tables',    (select count(*) from pg_tables where schemaname = 'public'),
    'policies',  (select count(*) from pg_policies where schemaname in ('public', 'storage')),
    'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'private')),
    'rows', (select count(*) from public.hire_categories) - 1 + (select count(*) from public.hire_products)
            + (select count(*) from public.hire_media) + (select count(*) from public.blog_posts)
  ) into v_after;

  raise exception 'DRYRUN_OK SG-20261214-01 before=% after=% checks:%', v_before, v_after, v_check;
end $dry$;
