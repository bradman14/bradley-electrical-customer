-- Booking ownership trigger and customer-directory sync tests.
-- Fixtures are rolled back at the end.

begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('11111111-1111-4111-8111-111111111111', 'Customer.A@Example.com', now()),
  ('22222222-2222-4222-8222-222222222222', '  Customer.B@Example.COM  ', now()),
  ('33333333-3333-4333-8333-333333333333', 'unconfirmed@example.com', null)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Authenticated booking trigger ignores client-supplied ownership fields.
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location, problem,
  access_token, customer_user_id, customer_email, status
) values (
  '10000000-0000-4000-8000-000000000001',
  'Authenticated Owner', '254710000301', 'Electrical Repairs', 'House', 'Nairobi',
  'Trigger test', '100000000000000000000000000000000000000000000001',
  '22222222-2222-4222-8222-222222222222', 'spoof@example.com', 'received'
);

do $$
declare
  v_request public.service_requests%rowtype;
  v_customer public.customers%rowtype;
begin
  select * into v_request
  from public.service_requests
  where id = '10000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_request.customer_user_id = '11111111-1111-4111-8111-111111111111'::uuid,
    'authenticated insert must derive customer_user_id from auth.uid()'
  );
  perform public._test_assert(
    v_request.customer_email = 'customer.a@example.com',
    'authenticated insert must derive normalized email from auth.users'
  );

  select * into v_customer from public.customers where phone = '254710000301';
  perform public._test_assert(v_customer.id is not null, 'booking sync must create a customer directory record');
  perform public._test_assert(
    v_customer.auth_user_id = '11111111-1111-4111-8111-111111111111'::uuid
    and v_customer.email = 'customer.a@example.com',
    'created customer record must receive verified ownership and email'
  );
end $$;

-- Unconfirmed auth accounts never retain ownership.
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_user_id, customer_email, status
) values (
  '10000000-0000-4000-8000-000000000002',
  'Unconfirmed Owner', '254710000302', 'Electrical Repairs', 'House', 'Nairobi',
  '100000000000000000000000000000000000000000000002',
  '11111111-1111-4111-8111-111111111111', 'spoof@example.com', 'received'
);

do $$
declare
  v_request public.service_requests%rowtype;
  v_customer public.customers%rowtype;
begin
  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000002';
  perform public._test_assert(
    v_request.customer_user_id is null and v_request.customer_email is null,
    'unconfirmed auth account ownership must be cleared'
  );

  select * into v_customer from public.customers where phone = '254710000302';
  perform public._test_assert(
    v_customer.id is not null and v_customer.auth_user_id is null and v_customer.email is null,
    'customer sync must not link unconfirmed ownership or email'
  );
end $$;

-- No auth subject clears spoofed ownership fields.
set local request.jwt.claims = '{"role":"authenticated"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_user_id, customer_email, status
) values (
  '10000000-0000-4000-8000-000000000003',
  'No Subject', '254710000303', 'Electrical Repairs', 'House', 'Nairobi',
  '100000000000000000000000000000000000000000000003',
  '11111111-1111-4111-8111-111111111111', 'spoof@example.com', 'received'
);

do $$
declare
  v_request public.service_requests%rowtype;
begin
  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000003';
  perform public._test_assert(
    v_request.customer_user_id is null and v_request.customer_email is null,
    'booking without auth subject must clear ownership'
  );
end $$;

-- ---------------------------------------------------------------------------
-- Trusted service_role path preserves verified ownership, derives email,
-- and clears unverified accounts.
-- ---------------------------------------------------------------------------
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_user_id, customer_email, status
) values (
  '10000000-0000-4000-8000-000000000004',
  'Service Role Owner', '254710000304', 'Electrical Repairs', 'House', 'Nairobi',
  '100000000000000000000000000000000000000000000004',
  '11111111-1111-4111-8111-111111111111', 'spoof@example.com', 'received'
);

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_user_id, customer_email, status
) values
  (
    '10000000-0000-4000-8000-000000000005',
    'Unconfirmed Service Role', '254710000305', 'Electrical Repairs', 'House', 'Nairobi',
    '100000000000000000000000000000000000000000000005',
    '33333333-3333-4333-8333-333333333333', 'unconfirmed@example.com', 'received'
  ),
  (
    '10000000-0000-4000-8000-000000000006',
    'Missing Account', '254710000306', 'Electrical Repairs', 'House', 'Nairobi',
    '100000000000000000000000000000000000000000000006',
    '99999999-9999-4999-8999-999999999999', 'missing@example.com', 'received'
  ),
  (
    '10000000-0000-4000-8000-000000000007',
    'Email Only', '254710000307', 'Electrical Repairs', 'House', 'Nairobi',
    '100000000000000000000000000000000000000000000007',
    null, 'spoof@example.com', 'received'
  ),
  (
    '10000000-0000-4000-8000-000000000008',
    'Mixed Case Email', '254710000308', 'Electrical Repairs', 'House', 'Nairobi',
    '100000000000000000000000000000000000000000000008',
    '22222222-2222-4222-8222-222222222222', 'spoof@example.com', 'received'
  );

reset role;

do $$
declare
  v_request public.service_requests%rowtype;
begin
  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000004';
  perform public._test_assert(
    v_request.customer_user_id = '11111111-1111-4111-8111-111111111111'::uuid
    and v_request.customer_email = 'customer.a@example.com',
    'service_role booking must preserve verified ownership and derive email from auth.users'
  );

  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000005';
  perform public._test_assert(
    v_request.customer_user_id is null and v_request.customer_email is null,
    'service_role booking with unconfirmed account must clear ownership'
  );

  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000006';
  perform public._test_assert(
    v_request.customer_user_id is null and v_request.customer_email is null,
    'service_role booking with missing account must clear ownership'
  );

  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000007';
  perform public._test_assert(
    v_request.customer_user_id is null and v_request.customer_email is null,
    'service_role booking without customer_user_id must clear spoofed email'
  );

  select * into v_request from public.service_requests where id = '10000000-0000-4000-8000-000000000008';
  perform public._test_assert(
    v_request.customer_email = 'customer.b@example.com',
    'service_role booking email must be lowercased and trimmed'
  );
end $$;

-- ---------------------------------------------------------------------------
-- Customer-directory sync only links an existing unowned record when the
-- saved email exactly matches the verified auth email (case/space-normalized).
-- ---------------------------------------------------------------------------
insert into public.customers (full_name, phone, email, location) values
  ('Mismatched Existing', '254710000310', 'other@example.com', 'Nairobi'),
  ('Matching Existing', '254710000311', '  Customer.A@Example.COM ', 'Nairobi');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_user_id, status
) values
  (
    '10000000-0000-4000-8000-000000000010',
    'Mismatch Booking', '254710000310', 'Electrical Repairs', 'House', 'Nairobi',
    '100000000000000000000000000000000000000000000010',
    '11111111-1111-4111-8111-111111111111', 'received'
  ),
  (
    '10000000-0000-4000-8000-000000000011',
    'Match Booking', '254710000311', 'Electrical Repairs', 'House', 'Nairobi',
    '100000000000000000000000000000000000000000000011',
    '11111111-1111-4111-8111-111111111111', 'received'
  );

reset role;

do $$
declare
  v_mismatch public.customers%rowtype;
  v_match public.customers%rowtype;
begin
  select * into v_mismatch from public.customers where phone = '254710000310';
  perform public._test_assert(
    v_mismatch.auth_user_id is null,
    'phone-matched customer with a different email must never be linked'
  );

  select * into v_match from public.customers where phone = '254710000311';
  perform public._test_assert(
    v_match.auth_user_id = '11111111-1111-4111-8111-111111111111'::uuid,
    'phone-matched customer with the same normalized email must be linked'
  );
end $$;

reset request.jwt.claims;

rollback;

select 'ownership trigger tests passed' as result;
