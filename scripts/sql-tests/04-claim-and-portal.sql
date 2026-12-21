-- Atomic claim RPC, authenticated portal RPC, and portal data isolation tests.

begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('add2067b-4a86-4ec6-a47f-57dda2bfe194', 'admin@boelectrical.test', now()),
  ('11111111-1111-4111-8111-111111111111', 'Customer.A@Example.com', now()),
  ('22222222-2222-4222-8222-222222222222', 'customer.b@example.com', now()),
  ('33333333-3333-4333-8333-333333333333', 'unconfirmed@example.com', null),
  ('44444444-4444-4444-8444-444444444444', 'wild_card@example.com', now())
on conflict (id) do nothing;

-- Directory records with deliberately mixed case/whitespace emails.
insert into public.customers (id, full_name, phone, email, location, auth_user_id, created_at) values
  ('aaaa0001-0000-4000-8000-000000000001', 'Customer A Primary', '254720000001',
   '  Customer.A@Example.COM ', 'Nairobi', null, '2026-01-01T00:00:00Z'),
  ('aaaa0003-0000-4000-8000-000000000003', 'Customer A Secondary', '254720000003',
   'customer.a@example.com', 'Nairobi', null, '2026-01-02T00:00:00Z'),
  ('bbbb0001-0000-4000-8000-000000000001', 'Customer B Primary', '254720000002',
   'customer.b@example.com', 'Mombasa',
   '22222222-2222-4222-8222-222222222222', '2026-01-03T00:00:00Z'),
  ('cccc0001-0000-4000-8000-000000000001', 'Wildcard Victim', '254720000004',
   'wildXcard@example.com', 'Kisumu', null, '2026-01-04T00:00:00Z');

-- Requests created through the trusted service_role path.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_user_id, customer_email, customer_id, status
) values
  (
    'a1000000-0000-4000-8000-000000000001', 'Customer A', '254730000001',
    'Electrical Repairs', 'House', 'Nairobi',
    'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1', null, null, null, 'received'
  ),
  (
    'a1000000-0000-4000-8000-000000000002', 'Customer A', '254730000002',
    'Electrical Repairs', 'House', 'Nairobi',
    'a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2', null, null,
    'aaaa0001-0000-4000-8000-000000000001', 'received'
  ),
  (
    'a1000000-0000-4000-8000-000000000003', 'Customer A', '254730000003',
    'Electrical Repairs', 'House', 'Nairobi',
    'a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3', null, null,
    'aaaa0003-0000-4000-8000-000000000003', 'received'
  ),
  (
    'b1000000-0000-4000-8000-000000000001', 'Customer B', '254730000004',
    'Electrical Installation', 'House', 'Mombasa',
    'b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1',
    '22222222-2222-4222-8222-222222222222', 'customer.b@example.com',
    'bbbb0001-0000-4000-8000-000000000001', 'received'
  ),
  (
    'c1000000-0000-4000-8000-000000000001', 'Cross Linked', '254730000005',
    'Electrical Repairs', 'House', 'Mombasa',
    'c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1', null, null,
    'bbbb0001-0000-4000-8000-000000000001', 'received'
  ),
  (
    'd1000000-0000-4000-8000-000000000001', 'Wildcard Request', '254730000006',
    'Electrical Repairs', 'House', 'Kisumu',
    'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1', null, null, null, 'received'
  ),
  (
    'e1000000-0000-4000-8000-000000000001', 'Direct Claim', '254730000007',
    'Electrical Repairs', 'House', 'Nairobi',
    'e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1', null, null, null, 'received'
  ),
  (
    'e2000000-0000-4000-8000-000000000001', 'Direct Cross Linked', '254730000008',
    'Electrical Repairs', 'House', 'Mombasa',
    'e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2', null, null,
    'bbbb0001-0000-4000-8000-000000000001', 'received'
  );

reset role;

-- ---------------------------------------------------------------------------
-- Client roles cannot execute the service-role-only Edge claim RPC.
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"role":"anon"}';
set local role anon;

do $$
begin
  perform public._test_denied(
    $q$select public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'anon must not execute the Edge claim RPC'
  );
  perform public._test_denied(
    $q$select public.bo_claim_request('e1000000-0000-4000-8000-000000000001'::uuid)$q$,
    'anon must not execute bo_claim_request'
  );
  perform public._test_denied(
    $q$select public.bo_claim_customer_records()$q$,
    'anon must not execute bo_claim_customer_records'
  );
  perform public._test_denied(
    $q$select public.bo_customer_portal_data()$q$,
    'anon must not execute bo_customer_portal_data'
  );
end $$;

reset role;

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
begin
  perform public._test_denied(
    $q$select public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'authenticated must not execute the Edge claim RPC directly'
  );
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Service-role Edge claim RPC validation and atomic claim behavior.
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;

do $$
begin
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      null
    )$q$,
    'PT401',
    'Edge claim must reject a null user id'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      null,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'PT400',
    'Edge claim must reject a null request id'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'short',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'PT400',
    'Edge claim must reject a short access token'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '33333333-3333-4333-8333-333333333333'::uuid
    )$q$,
    'PT403',
    'Edge claim must reject an unconfirmed email account'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'ffffffffffffffffffffffffffffffffffffffffffffffff',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'PT404',
    'Edge claim must reject a wrong access token'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'PT404',
    'Edge claim must reject a missing request'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'b1000000-0000-4000-8000-000000000001'::uuid,
      'b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'PT409',
    'Edge claim must reject a request already owned by another account'
  );
  perform public._test_error_code(
    $q$select public.bo_edge_claim_customer_request(
      'c1000000-0000-4000-8000-000000000001'::uuid,
      'c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1',
      '11111111-1111-4111-8111-111111111111'::uuid
    )$q$,
    'PT409',
    'Edge claim must reject a request linked to another account customer record'
  );

  perform public._test_assert(
    public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    'Edge claim must succeed for the unowned request'
  );
  perform public._test_assert(
    public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000001'::uuid,
      'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    'Edge claim must be idempotent for the same owner'
  );
  perform public._test_assert(
    public.bo_edge_claim_customer_request(
      'a1000000-0000-4000-8000-000000000002'::uuid,
      'a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2',
      '11111111-1111-4111-8111-111111111111'::uuid
    ),
    'Edge claim must succeed for a request already linked to the same customer record'
  );
  perform public._test_assert(
    public.bo_edge_claim_customer_request(
      'd1000000-0000-4000-8000-000000000001'::uuid,
      'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1',
      '44444444-4444-4444-8444-444444444444'::uuid
    ),
    'Edge claim must succeed for the wildcard-email account'
  );
end $$;

reset role;

do $$
declare
  v_request public.service_requests%rowtype;
  v_customer public.customers%rowtype;
begin
  select * into v_request from public.service_requests where id = 'a1000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_request.customer_user_id = '11111111-1111-4111-8111-111111111111'::uuid
    and v_request.customer_email = 'customer.a@example.com'
    and v_request.customer_id = 'aaaa0001-0000-4000-8000-000000000001'::uuid,
    'Edge claim must link the earliest matching customer record and normalized email'
  );

  select * into v_customer from public.customers where id = 'aaaa0001-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_customer.auth_user_id = '11111111-1111-4111-8111-111111111111'::uuid,
    'Edge claim must claim unowned matching customer records'
  );

  select * into v_customer from public.customers where id = 'aaaa0003-0000-4000-8000-000000000003';
  perform public._test_assert(
    v_customer.auth_user_id = '11111111-1111-4111-8111-111111111111'::uuid,
    'Edge claim must claim every unowned exact-email customer record'
  );

  select * into v_request from public.service_requests where id = 'c1000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_request.customer_user_id is null,
    'rejected cross-account claim must leave the request unowned'
  );

  select * into v_request from public.service_requests where id = 'd1000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_request.customer_user_id = '44444444-4444-4444-8444-444444444444'::uuid
    and v_request.customer_id is null,
    'wildcard email claim must not link another customer record'
  );

  select * into v_customer from public.customers where id = 'cccc0001-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_customer.auth_user_id is null,
    'wildcard underscore in claimant email must be treated literally'
  );

  select * into v_request from public.service_requests where id = 'a1000000-0000-4000-8000-000000000003';
  perform public._test_assert(
    v_request.customer_user_id is null,
    'Edge claim only claims customer records; linked requests are linked by bo_claim_customer_records'
  );
end $$;

-- ---------------------------------------------------------------------------
-- Authenticated bo_claim_customer_records claims exact-email records and
-- links requests already attached to those records.
-- ---------------------------------------------------------------------------
insert into public.customers (id, full_name, phone, email, location, auth_user_id, created_at) values
  ('aaaa0004-0000-4000-8000-000000000004', 'Customer A Fourth', '254720000005',
   'customer.a@example.com', 'Nairobi', null, '2026-01-05T00:00:00Z');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_id, status
) values (
  'a1000000-0000-4000-8000-000000000004', 'Customer A', '254730000009',
  'Electrical Repairs', 'House', 'Nairobi',
  'a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4',
  'aaaa0004-0000-4000-8000-000000000004', 'received'
);

reset role;

set local request.headers = '{}';
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
set local role authenticated;

do $$
begin
  perform public._test_error_code(
    $q$select public.bo_claim_customer_records()$q$,
    '42501',
    'unconfirmed account must not claim customer records'
  );
end $$;

reset role;

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_claimed integer;
begin
  select public.bo_claim_customer_records() into v_claimed;
  perform public._test_assert(v_claimed = 1, 'authenticated claim must claim exactly the remaining matching record');
end $$;

reset role;

do $$
declare
  v_customer public.customers%rowtype;
  v_request public.service_requests%rowtype;
begin
  select * into v_customer from public.customers where id = 'aaaa0004-0000-4000-8000-000000000004';
  perform public._test_assert(
    v_customer.auth_user_id = '11111111-1111-4111-8111-111111111111'::uuid,
    'bo_claim_customer_records must link the matching unowned record'
  );

  select * into v_request from public.service_requests where id = 'a1000000-0000-4000-8000-000000000003';
  perform public._test_assert(
    v_request.customer_user_id = '11111111-1111-4111-8111-111111111111'::uuid
    and v_request.customer_email = 'customer.a@example.com',
    'bo_claim_customer_records must link requests attached to a newly claimed customer'
  );

  select * into v_request from public.service_requests where id = 'a1000000-0000-4000-8000-000000000004';
  perform public._test_assert(
    v_request.customer_user_id = '11111111-1111-4111-8111-111111111111'::uuid,
    'bo_claim_customer_records must link the fourth customer request'
  );
end $$;

-- ---------------------------------------------------------------------------
-- Authenticated bo_claim_request requires the token header, rejects another
-- owner or another account's customer link, and links only owned customers.
-- ---------------------------------------------------------------------------
set local request.headers = '{"bo_access_token":"wrongwrongwrongwrongwrongwrongwrongwrong"}';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
begin
  perform public._test_error_code(
    $q$select public.bo_claim_request('e1000000-0000-4000-8000-000000000001'::uuid)$q$,
    '42501',
    'bo_claim_request must reject a wrong token header'
  );
  perform public._test_error_code(
    $q$select public.bo_claim_request('e2000000-0000-4000-8000-000000000001'::uuid)$q$,
    '42501',
    'bo_claim_request must reject a wrong token before ownership checks'
  );
end $$;

reset role;

set local request.headers = '{"bo_access_token":"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"}';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
begin
  perform public._test_assert(
    public.bo_claim_request('e1000000-0000-4000-8000-000000000001'::uuid),
    'bo_claim_request must succeed with the correct token header'
  );
  perform public._test_error_code(
    $q$select public.bo_claim_request('e2000000-0000-4000-8000-000000000001'::uuid)$q$,
    '42501',
    'bo_claim_request must reject a request linked to another account customer record'
  );
end $$;

reset role;

do $$
declare
  v_request public.service_requests%rowtype;
begin
  select * into v_request from public.service_requests where id = 'e1000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_request.customer_user_id = '11111111-1111-4111-8111-111111111111'::uuid
    and v_request.customer_email = 'customer.a@example.com'
    and v_request.customer_id = 'aaaa0001-0000-4000-8000-000000000001'::uuid,
    'bo_claim_request must link verified ownership and the earliest owned customer'
  );

  select * into v_request from public.service_requests where id = 'e2000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    v_request.customer_user_id is null,
    'rejected bo_claim_request must leave the request unchanged'
  );
end $$;

set local request.headers = '{"bo_access_token":"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"}';
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
set local role authenticated;

do $$
begin
  perform public._test_error_code(
    $q$select public.bo_claim_request('e1000000-0000-4000-8000-000000000001'::uuid)$q$,
    '42501',
    'a second account must not claim a request already owned by another account'
  );
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Portal data isolation: customers, quotations, invoices and payments.
-- ---------------------------------------------------------------------------
insert into public.quotations (
  id, quote_number, customer_id, status, subtotal, tax_rate, tax_amount, total, created_at
) values
  ('90000000-0000-4000-8000-000000000001', 'QT-0001',
   'aaaa0001-0000-4000-8000-000000000001', 'draft', 100, 0, 0, 100, '2026-02-01T00:00:00Z'),
  ('90000000-0000-4000-8000-000000000002', 'QT-0002',
   'aaaa0001-0000-4000-8000-000000000001', 'sent', 1000, 16, 160, 1160, '2026-02-02T00:00:00Z'),
  ('90000000-0000-4000-8000-000000000003', 'QT-0003',
   'bbbb0001-0000-4000-8000-000000000001', 'sent', 500, 0, 0, 500, '2026-02-03T00:00:00Z');

insert into public.document_items (
  document_type, quotation_id, item_type, description, quantity, unit_price, line_total, sort_order
) values
  ('quotation', '90000000-0000-4000-8000-000000000002', 'material', 'Wiring', 2, 500, 1000, 0),
  ('quotation', '90000000-0000-4000-8000-000000000003', 'labour', 'B work', 1, 500, 500, 0);

insert into public.invoices (
  id, invoice_number, customer_id, quotation_id, status, subtotal, tax_rate, tax_amount, total, created_at
) values
  ('91000000-0000-4000-8000-000000000001', 'INV-0001',
   'aaaa0001-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002',
   'unpaid', 1000, 16, 160, 1160, '2026-02-04T00:00:00Z'),
  ('91000000-0000-4000-8000-000000000002', 'INV-0002',
   'bbbb0001-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000003',
   'unpaid', 500, 0, 0, 500, '2026-02-05T00:00:00Z');

insert into public.document_items (
  document_type, invoice_id, item_type, description, quantity, unit_price, line_total, sort_order
) values
  ('invoice', '91000000-0000-4000-8000-000000000001', 'material', 'Wiring', 2, 500, 1000, 0),
  ('invoice', '91000000-0000-4000-8000-000000000002', 'labour', 'B work', 1, 500, 500, 0);

set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
update public.service_requests
set job_price = case id
  when 'a1000000-0000-4000-8000-000000000001'::uuid then 1000
  when 'b1000000-0000-4000-8000-000000000001'::uuid then 1000
  else job_price
end
where id in (
  'a1000000-0000-4000-8000-000000000001'::uuid,
  'b1000000-0000-4000-8000-000000000001'::uuid
);

set local request.jwt.claims = '{"sub":"add2067b-4a86-4ec6-a47f-57dda2bfe194","role":"authenticated"}';
set local role authenticated;
select public.bo_record_service_request_payment(
  '92000000-0000-4000-8000-000000000001'::uuid,
  'a1000000-0000-4000-8000-000000000001'::uuid,
  400, '2026-02-06', 'mpesa', 'MPESA-A-123', 'Deposit'
);
select public.bo_record_service_request_payment(
  '92000000-0000-4000-8000-000000000002'::uuid,
  'b1000000-0000-4000-8000-000000000001'::uuid,
  500, '2026-02-07', 'cash', 'CASH-B-999', null
);
reset role;

set local request.headers = '{}';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_data jsonb;
begin
  v_data := public.bo_customer_portal_data();

  perform public._test_assert(
    jsonb_array_length(v_data -> 'customers') >= 1
    and exists (
      select 1
      from jsonb_array_elements(v_data -> 'customers') item
      where item ->> 'full_name' = 'Customer A Primary'
    )
    and not exists (
      select 1
      from jsonb_array_elements(v_data -> 'customers') item
      where item ->> 'full_name' = 'Customer B Primary'
    ),
    'portal customers must be scoped to the signed-in account'
  );

  perform public._test_assert(
    jsonb_array_length(v_data -> 'quotations') = 1
    and (v_data -> 'quotations' -> 0 ->> 'quote_number') = 'QT-0002'
    and jsonb_array_length(v_data -> 'quotations' -> 0 -> 'items') = 1,
    'portal quotations must exclude drafts and other accounts'
  );

  perform public._test_assert(
    jsonb_array_length(v_data -> 'invoices') = 1
    and (v_data -> 'invoices' -> 0 ->> 'invoice_number') = 'INV-0001'
    and jsonb_array_length(v_data -> 'invoices' -> 0 -> 'items') = 1,
    'portal invoices must be scoped with line items'
  );

  perform public._test_assert(
    jsonb_array_length(v_data -> 'payments') = 1
    and (v_data -> 'payments' -> 0 ->> 'reference') = 'MPESA-A-123'
    and (v_data -> 'payments' -> 0 ->> 'amount')::numeric = 400,
    'portal payments must be scoped to the account requests with parsed reference'
  );
end $$;

reset role;

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_data jsonb;
begin
  v_data := public.bo_customer_portal_data();

  perform public._test_assert(
    not exists (
      select 1
      from jsonb_array_elements(v_data -> 'customers') item
      where item ->> 'full_name' = 'Customer A Primary'
    )
    and jsonb_array_length(v_data -> 'quotations') = 1
    and (v_data -> 'quotations' -> 0 ->> 'quote_number') = 'QT-0003'
    and jsonb_array_length(v_data -> 'invoices') = 1
    and (v_data -> 'invoices' -> 0 ->> 'invoice_number') = 'INV-0002'
    and jsonb_array_length(v_data -> 'payments') = 1
    and (v_data -> 'payments' -> 0 ->> 'reference') = 'CASH-B-999',
    'portal data for account B must exclude account A records'
  );
end $$;

reset role;

set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_data jsonb;
begin
  v_data := public.bo_customer_portal_data();
  perform public._test_assert(
    not exists (
      select 1
      from jsonb_array_elements(v_data -> 'customers') item
      where item ->> 'full_name' = 'Wildcard Victim'
    ),
    'portal email matching must treat underscore literally'
  );
end $$;

reset role;

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
set local role authenticated;

do $$
declare
  v_data jsonb;
begin
  v_data := public.bo_customer_portal_data();
  perform public._test_assert(
    jsonb_array_length(v_data -> 'customers') = 0
    and jsonb_array_length(v_data -> 'quotations') = 0
    and jsonb_array_length(v_data -> 'invoices') = 0
    and jsonb_array_length(v_data -> 'payments') = 0,
    'unconfirmed account must receive no portal data'
  );
end $$;

reset role;
reset request.headers;
reset request.jwt.claims;

rollback;

select 'claim and portal RPC tests passed' as result;
