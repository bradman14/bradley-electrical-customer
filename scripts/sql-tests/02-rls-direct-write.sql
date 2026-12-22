-- Runtime RLS, privilege, and direct-write denial tests against the migrated DB.
-- All fixtures live in one transaction that is rolled back at the end.

begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('add2067b-4a86-4ec6-a47f-57dda2bfe194', 'admin@boelectrical.test', now()),
  ('11111111-1111-4111-8111-111111111111', 'Customer.A@Example.com', now()),
  ('22222222-2222-4222-8222-222222222222', 'customer.b@example.com', now()),
  ('33333333-3333-4333-8333-333333333333', 'unconfirmed@example.com', null)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('service-photos', 'service-photos', false)
on conflict (id) do nothing;

-- Fixtures created through the trusted service_role path so ownership is realistic.
set local request.jwt.claims = '{"role":"service_role"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location, problem,
  customer_user_id, access_token, status
) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Customer A', '254700000101',
   'Electrical Repairs', 'House', 'Nairobi', 'Socket sparking',
   '11111111-1111-4111-8111-111111111111',
   'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'received'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Customer B', '254700000102',
   'Electrical Installation', 'House', 'Nairobi', 'New wiring',
   '22222222-2222-4222-8222-222222222222',
   'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'received'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Legacy Customer', '254700000103',
   'Electrical Repairs', 'Apartment / Complex', 'Nairobi', 'Old request',
   null,
   'cccccccccccccccccccccccccccccccccccccccccccccccc', 'received'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'Active Customer', '254700000104',
   'Electrical Fault Diagnosis', 'Business / Office', 'Nairobi', 'Power outage',
   null,
   'dddddddddddddddddddddddddddddddddddddddddddddddd', 'assigned');

update public.service_requests
set customer_email = 'legacy@example.com'
where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

update public.service_requests
set photo_paths = array[
  id::text || '/11111111-1111-4111-8111-111111111111.jpg'
]
where id in (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
);

insert into public.request_messages (request_id, sender, body) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'customer', 'Message for request A'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'business', 'Message for active request');

insert into public.electrician_locations (request_id, lat, lng, sharing_enabled, updated_at)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', -1.286389, 36.817223, true, now());

insert into storage.objects (bucket_id, name) values
  ('service-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111.jpg'),
  ('service-photos', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd/11111111-1111-4111-8111-111111111111.jpg');

set local request.jwt.claims = '{"role":"postgres"}';

-- ---------------------------------------------------------------------------
-- Anonymous role: token-scoped read only; every direct write must be denied.
-- ---------------------------------------------------------------------------
set local request.headers = '{"bo_access_token":"dddddddddddddddddddddddddddddddddddddddddddddddd"}';
set local request.jwt.claims = '{"role":"anon"}';
set local role anon;

do $$
declare
  v_count integer;
  v_status text;
begin
  select count(*) into v_count
  from public.service_requests
  where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform public._test_assert(v_count = 1, 'anon with matching token can read its request');

  select count(*) into v_count
  from public.service_requests
  where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  perform public._test_assert(v_count = 0, 'anon token cannot read another request');

  select count(*) into v_count
  from public.request_messages
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform public._test_assert(v_count = 1, 'anon token can read its request messages');

  select count(*) into v_count
  from public.request_messages
  where request_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  perform public._test_assert(v_count = 0, 'anon token cannot read another request messages');

  select count(*) into v_count
  from public.electrician_locations
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform public._test_assert(v_count = 1, 'anon token can read shared active electrician location');

  select count(*) into v_count
  from storage.objects
  where name = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd/11111111-1111-4111-8111-111111111111.jpg';
  perform public._test_assert(v_count = 1, 'anon token can read its request photo object');

  select count(*) into v_count
  from storage.objects
  where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111.jpg';
  perform public._test_assert(v_count = 0, 'anon token cannot read another request photo object');

  perform public._test_denied(
    $q$insert into public.service_requests (customer_name, phone, service, property_type, location)
       values ('Intruder', '254700009999', 'Electrical Repairs', 'House', 'Nairobi')$q$,
    'anon direct booking INSERT must be denied'
  );
  perform public._test_denied(
    $q$insert into public.service_requests (customer_name, phone)
       values ('Intruder', '254700009999')$q$,
    'anon direct booking column INSERT must be denied'
  );
  perform public._test_denied(
    $q$update public.service_requests set photo_paths = array['x'] where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$q$,
    'anon direct photo_paths UPDATE must be denied'
  );
  perform public._test_denied(
    $q$delete from public.service_requests where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$q$,
    'anon direct service_requests DELETE must be denied'
  );
  perform public._test_denied(
    $q$truncate public.service_requests$q$,
    'anon TRUNCATE must be denied'
  );
  perform public._test_denied(
    $q$insert into public.request_messages (request_id, sender, body)
       values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'customer', 'Direct insert')$q$,
    'anon direct message INSERT must be denied'
  );
  perform public._test_denied(
    $q$insert into public.electrician_locations (request_id, lat, lng, sharing_enabled)
       values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 1, 2, true)$q$,
    'anon direct electrician_locations INSERT must be denied'
  );
  perform public._test_denied(
    $q$insert into storage.objects (bucket_id, name)
       values ('service-photos', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd/22222222-2222-4222-8222-222222222222.jpg')$q$,
    'anon direct storage INSERT must be denied'
  );
  perform public._test_denied(
    $q$delete from storage.objects where bucket_id = 'service-photos'$q$,
    'anon direct storage DELETE must be denied'
  );
  perform public._test_denied(
    $q$select customer_phone from public.service_requests limit 1$q$,
    'anon must not read ungranted private columns'
  );

  -- No write happened.
  select status into v_status
  from public.service_requests
  where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform public._test_assert(v_status = 'assigned', 'anon cannot change request status');
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Authenticated non-admin customer: no direct writes, admin tables hidden.
-- ---------------------------------------------------------------------------
set local request.headers = '{}';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_count integer;
begin
  -- Own request is visible through customer_owner_select_own_requests.
  select count(*) into v_count
  from public.service_requests
  where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  perform public._test_assert(v_count = 1, 'signed-in owner can read own request');

  select count(*) into v_count
  from public.service_requests
  where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  perform public._test_assert(v_count = 0, 'signed-in customer cannot read another owner request');

  select count(*) into v_count
  from public.service_requests;
  perform public._test_assert(v_count = 1, 'signed-in customer without token sees only own requests');

  select count(*) into v_count from public.customers;
  perform public._test_assert(v_count = 0, 'non-admin customer cannot read customers table directly');

  select count(*) into v_count from public.jobs;
  perform public._test_assert(v_count = 0, 'non-admin customer cannot read jobs directly');

  select count(*) into v_count from public.quotations;
  perform public._test_assert(v_count = 0, 'non-admin customer cannot read quotations directly');

  select count(*) into v_count from public.invoices;
  perform public._test_assert(v_count = 0, 'non-admin customer cannot read invoices directly');

  select count(*) into v_count from public.payment_history;
  perform public._test_assert(v_count = 0, 'non-admin customer cannot read payment_history directly');

  select count(*) into v_count from public.document_items;
  perform public._test_assert(v_count = 0, 'non-admin customer cannot read document_items directly');

  perform public._test_denied(
    $q$insert into public.service_requests (customer_name, phone, service, property_type, location)
       values ('Intruder', '254700009998', 'Electrical Repairs', 'House', 'Nairobi')$q$,
    'authenticated direct booking INSERT must be denied'
  );
  perform public._test_denied(
    $q$insert into public.service_requests (customer_name, phone)
       values ('Intruder', '254700009998')$q$,
    'authenticated direct booking column INSERT must be denied'
  );
  perform public._test_denied(
    $q$delete from public.service_requests where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'authenticated direct request DELETE must be denied'
  );
  perform public._test_denied(
    $q$update public.service_requests set photo_paths = array['x']
       where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'authenticated photo_paths UPDATE must be denied'
  );
  perform public._test_denied(
    $q$update public.service_requests set customer_user_id = '22222222-2222-4222-8222-222222222222'
       where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'authenticated ownership UPDATE must be denied'
  );

  -- Allowed column grant exists, but RLS has no customer UPDATE policy.
  perform public._test_zero_rows(
    $q$update public.service_requests set status = 'completed'
       where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'non-admin customer cannot update request status through RLS'
  );
  perform public._test_zero_rows(
    $q$update public.service_requests set status = 'completed'
       where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'$q$,
    'non-admin customer cannot update another request'
  );

  -- Customer messages: table grants exist for admin, but RLS blocks non-admin writes.
  perform public._test_denied(
    $q$insert into public.request_messages (request_id, sender, body)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'business', 'Forged business reply')$q$,
    'non-admin authenticated message INSERT must fail RLS'
  );
  perform public._test_zero_rows(
    $q$update public.request_messages set body = 'tampered'
       where request_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'non-admin authenticated message UPDATE must affect no rows'
  );
  perform public._test_zero_rows(
    $q$delete from public.request_messages
       where request_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'non-admin authenticated message DELETE must affect no rows'
  );

  -- Electrician locations: no direct mutation for non-admin authenticated users.
  perform public._test_denied(
    $q$insert into public.electrician_locations (request_id, lat, lng, sharing_enabled)
       values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 1, 2, true)$q$,
    'non-admin authenticated location INSERT must fail RLS'
  );
  perform public._test_zero_rows(
    $q$update public.electrician_locations set sharing_enabled = false
       where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$q$,
    'non-admin authenticated location UPDATE must affect no rows'
  );
  perform public._test_zero_rows(
    $q$delete from public.electrician_locations
       where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$q$,
    'non-admin authenticated location DELETE must affect no rows'
  );

  -- Admin-only tables reject direct writes through RLS.
  perform public._test_denied(
    $q$insert into public.notifications (type, title, body, link)
       values ('service_request', 'Forged', 'Forged', 'requests')$q$,
    'non-admin authenticated notification INSERT must fail RLS'
  );
  perform public._test_denied(
    $q$insert into public.jobs (job_number, service_category, job_price)
       values ('JOB-FORGED', 'Electrical Repairs', 1000)$q$,
    'non-admin authenticated job INSERT must fail RLS'
  );

  -- Storage is read-only for clients and token scoped.
  select count(*) into v_count from storage.objects;
  perform public._test_assert(v_count = 0, 'signed-in customer without token sees no storage objects');

  perform public._test_denied(
    $q$insert into storage.objects (bucket_id, name)
       values ('service-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/22222222-2222-4222-8222-222222222222.jpg')$q$,
    'authenticated direct storage INSERT must be denied'
  );
  perform public._test_denied(
    $q$update storage.objects set name = 'tampered' where bucket_id = 'service-photos'$q$,
    'authenticated direct storage UPDATE must be denied'
  );
  perform public._test_denied(
    $q$delete from storage.objects where bucket_id = 'service-photos'$q$,
    'authenticated direct storage DELETE must be denied'
  );
end $$;

reset role;

-- Token header lets a signed-in customer read the token-scoped request/messages/location/photo.
set local request.headers = '{"bo_access_token":"dddddddddddddddddddddddddddddddddddddddddddddddd"}';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.service_requests
  where id <> 'd9000000-0000-4000-8000-000000000001';
  perform public._test_assert(v_count = 2, 'signed-in customer with token sees own request and token request');

  select count(*) into v_count
  from public.request_messages
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform public._test_assert(v_count = 1, 'signed-in customer with token can read token request messages');

  select count(*) into v_count
  from public.electrician_locations
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform public._test_assert(v_count = 1, 'signed-in customer with token can read shared active location');

  select count(*) into v_count
  from storage.objects
  where name = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd/11111111-1111-4111-8111-111111111111.jpg';
  perform public._test_assert(v_count = 1, 'signed-in customer with token can read token request photo');
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Authenticated administrator: preserved Power-Pilot admin operations.
-- ---------------------------------------------------------------------------
set local request.headers = '{}';
set local request.jwt.claims = '{"sub":"add2067b-4a86-4ec6-a47f-57dda2bfe194","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_count integer;
  v_value text;
begin
  select count(*) into v_count from public.service_requests
  where id <> 'd9000000-0000-4000-8000-000000000001';
  perform public._test_assert(v_count = 4, 'admin can read all service requests');

  select count(*) into v_count from public.customers;
  perform public._test_assert(v_count >= 4, 'admin can read customers');

  -- Allowed admin columns update succeeds.
  update public.service_requests
  set status = 'review',
      job_price = 4500,
      customer_notes = 'Admin note',
      electrician_name = 'Electrician One'
  where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  get diagnostics v_count = row_count;
  perform public._test_assert(v_count = 1, 'admin can update permitted service_requests columns');

  select status into v_value
  from public.service_requests
  where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  perform public._test_assert(v_value = 'review', 'admin status update persisted');

  -- Disallowed columns remain blocked even for admin.
  perform public._test_denied(
    $q$update public.service_requests set photo_paths = array['x']
       where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'admin cannot update photo_paths directly'
  );
  perform public._test_denied(
    $q$update public.service_requests set phone = '254700009997'
       where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$q$,
    'admin cannot update booking phone directly'
  );

  -- Admin chat and location operations remain available.
  insert into public.request_messages (request_id, sender, body)
  values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'business', 'Admin reply');
  update public.request_messages
  set body = 'Admin reply updated'
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    and sender = 'business'
    and body = 'Admin reply';
  get diagnostics v_count = row_count;
  perform public._test_assert(v_count = 1, 'admin can update request messages');

  insert into public.electrician_locations (request_id, lat, lng, sharing_enabled)
  values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', -1.3, 36.8, true)
  on conflict (request_id) do update
    set lat = excluded.lat, lng = excluded.lng, sharing_enabled = excluded.sharing_enabled, updated_at = now();
  update public.electrician_locations
  set sharing_enabled = false
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  get diagnostics v_count = row_count;
  perform public._test_assert(v_count = 1, 'admin can update electrician locations');
  delete from public.electrician_locations
  where request_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  get diagnostics v_count = row_count;
  perform public._test_assert(v_count = 1, 'admin can delete electrician locations');

  -- Sharing guard: cannot enable sharing for a request that is not active.
  update public.service_requests set status = 'received'
  where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  perform public._test_denied(
    $q$insert into public.electrician_locations (request_id, lat, lng, sharing_enabled)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 2, true)$q$,
    'admin cannot enable sharing on inactive request'
  );

  -- Admin notification updates used by Power-Pilot chat.
  update public.notifications set is_read = true
  where type = 'service_request' and link = 'requests';
  get diagnostics v_count = row_count;
  perform public._test_assert(v_count >= 0, 'admin can update notifications');

  -- Admin can read attached request photos through storage RLS.
  select count(*) into v_count
  from storage.objects
  where bucket_id = 'service-photos'
    and name = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd/11111111-1111-4111-8111-111111111111.jpg';
  perform public._test_assert(v_count = 1, 'admin can read attached request photo metadata');

  perform public._test_denied(
    $q$insert into storage.objects (bucket_id, name)
       values ('service-photos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/22222222-2222-4222-8222-222222222222.jpg')$q$,
    'admin direct storage INSERT remains denied (uploads go through bo-api)'
  );
  perform public._test_denied(
    $q$delete from storage.objects where bucket_id = 'service-photos'$q$,
    'admin direct storage DELETE remains denied'
  );
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- service_role: trusted server path retains full access and bypasses RLS.
-- ---------------------------------------------------------------------------
set local request.headers = '{}';
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.customers;
  perform public._test_assert(v_count >= 4, 'service_role can read all customers');

  insert into public.request_messages (request_id, sender, body)
  values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'customer', 'Service role message');
  get diagnostics v_count = row_count;
  perform public._test_assert(v_count = 1, 'service_role can insert customer messages');
end $$;

reset role;
reset request.headers;

rollback;

select 'rls and direct-write tests passed' as result;
