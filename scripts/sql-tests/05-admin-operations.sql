-- Power-Pilot administrator operations: document save, job creation, job
-- status updates, payment recording and quotation conversion.

begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('add2067b-4a86-4ec6-a47f-57dda2bfe194', 'admin@boelectrical.test', now()),
  ('11111111-1111-4111-8111-111111111111', 'customer.a@example.com', now())
on conflict (id) do nothing;

insert into public.customers (id, full_name, phone, email, location) values
  ('aaaa0001-0000-4000-8000-000000000001', 'Customer A', '254750000001',
   'customer.a@example.com', 'Nairobi'),
  ('bbbb0001-0000-4000-8000-000000000001', 'Customer B', '254750000002',
   'customer.b@example.com', 'Mombasa');

insert into public.technicians (id, full_name, phone, availability) values
  ('70000000-0000-4000-8000-000000000001', 'Tech One', '254750000010', 'available');

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, customer_id, status, job_price, amount_paid
) values
  (
    '81000000-0000-4000-8000-000000000001', 'Customer A', '254740000001',
    'Electrical Repairs', 'House', 'Nairobi',
    '810000000000000000000000000000000000000000000001',
    'aaaa0001-0000-4000-8000-000000000001', 'received', null, 0
  ),
  (
    '81000000-0000-4000-8000-000000000002', 'Customer A', '254740000002',
    'Electrical Repairs', 'House', 'Nairobi',
    '810000000000000000000000000000000000000000000002',
    'aaaa0001-0000-4000-8000-000000000001', 'cancelled', 500, 0
  ),
  (
    '81000000-0000-4000-8000-000000000003', 'Customer A', '254740000003',
    'Electrical Repairs', 'House', 'Nairobi',
    '810000000000000000000000000000000000000000000003',
    'aaaa0001-0000-4000-8000-000000000001', 'received', null, 0
  );

insert into public.quotations (
  id, quote_number, customer_id, status, subtotal, tax_rate, tax_amount, total, notes
) values
  ('82000000-0000-4000-8000-000000000001', 'QT-1001',
   'aaaa0001-0000-4000-8000-000000000001', 'sent', 1000, 16, 160, 1160, 'First quote notes'),
  ('82000000-0000-4000-8000-000000000002', 'QT-1002',
   'aaaa0001-0000-4000-8000-000000000001', 'sent', 500, 0, 0, 500, 'Second quote notes'),
  ('82000000-0000-4000-8000-000000000003', 'QT-1003',
   'aaaa0001-0000-4000-8000-000000000001', 'rejected', 100, 0, 0, 100, 'Rejected quote'),
  ('82000000-0000-4000-8000-000000000004', 'QT-1004',
   'aaaa0001-0000-4000-8000-000000000001', 'sent', 100, 0, 0, 100, 'Empty quote'),
  ('82000000-0000-4000-8000-000000000005', 'QT-1005',
   'aaaa0001-0000-4000-8000-000000000001', 'draft', 100, 0, 0, 100, 'Editable quote');

insert into public.document_items (
  document_type, quotation_id, item_type, description, quantity, unit_price, line_total, sort_order
) values
  ('quotation', '82000000-0000-4000-8000-000000000001', 'material', 'Wiring', 2, 500, 1000, 0),
  ('quotation', '82000000-0000-4000-8000-000000000001', 'labour', 'Installation', 1, 0, 0, 1),
  ('quotation', '82000000-0000-4000-8000-000000000002', 'material', 'Fixture', 1, 500, 500, 0),
  ('quotation', '82000000-0000-4000-8000-000000000003', 'material', 'Rejected item', 1, 100, 100, 0),
  ('quotation', '82000000-0000-4000-8000-000000000005', 'material', 'Old item', 1, 100, 100, 0);

-- ---------------------------------------------------------------------------
-- Non-administrator signed-in customer cannot invoke admin RPCs.
-- ---------------------------------------------------------------------------
set local request.headers = '{}';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $do$
begin
  perform public._test_error_code(
    $q$select * from public.bo_create_job(
      'aaaa0001-0000-4000-8000-000000000001'::uuid, 'Electrical Repairs',
      null, '81000000-0000-4000-8000-000000000001'::uuid, 'Fix', 'Nairobi',
      null, current_date, 1000, 400, 200, null
    )$q$,
    '42501',
    'non-admin must not create jobs'
  );
  perform public._test_error_code(
    $q$select * from public.bo_update_job_status(
      '00000000-0000-4000-8000-000000000001'::uuid, 'completed'
    )$q$,
    '42501',
    'non-admin must not update job status'
  );
  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000001'::uuid,
      '81000000-0000-4000-8000-000000000001'::uuid, 100,
      current_date, 'mpesa', 'X', null
    )$q$,
    '42501',
    'non-admin must not record payments'
  );
  perform public._test_error_code(
    $q$select * from public.bo_convert_quotation(
      '82000000-0000-4000-8000-000000000001'::uuid, 'invoice'
    )$q$,
    '42501',
    'non-admin must not convert quotations'
  );
  perform public._test_error_code(
    $q$select * from public.bo_save_document(
      'invoice', null, 'aaaa0001-0000-4000-8000-000000000001'::uuid,
      0, null, null, 'x', '[{"item_type":"material","description":"x","quantity":1,"unit_price":1}]'::jsonb
    )$q$,
    '42501',
    'non-admin must not save documents'
  );
end $do$;

reset role;

-- ---------------------------------------------------------------------------
-- Administrator operations succeed and enforce business rules.
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"add2067b-4a86-4ec6-a47f-57dda2bfe194","role":"authenticated"}';
set local role authenticated;

do $do$
declare
  v_doc_id uuid;
  v_doc_number text;
  v_job public.jobs%rowtype;
  v_job2 public.jobs%rowtype;
  v_payment public.payment_history%rowtype;
  v_invoice public.invoices%rowtype;
  v_created_id uuid;
  v_created_number text;
  v_count integer;
  v_value text;
  v_request_price numeric;
  v_quote_status text;
begin
  -- Document creation with tax and update with item replacement.
  select * into v_doc_id, v_doc_number
  from public.bo_save_document(
    'invoice', null, 'aaaa0001-0000-4000-8000-000000000001'::uuid,
    16, null, current_date + 14, 'Test invoice',
    $json$[{"item_type":"material","description":"Cable","quantity":2,"unit_price":500}]$json$::jsonb
  );
  perform public._test_assert(
    v_doc_number like 'INV-%',
    'bo_save_document must generate an invoice number'
  );
  select * into v_invoice from public.invoices where id = v_doc_id;
  perform public._test_assert(
    v_invoice.subtotal = 1000 and v_invoice.tax_amount = 160 and v_invoice.total = 1160
    and v_invoice.status = 'unpaid',
    'bo_save_document must calculate invoice totals'
  );
  select count(*) into v_count from public.document_items where invoice_id = v_doc_id;
  perform public._test_assert(v_count = 1, 'bo_save_document must store invoice line items');

  select * into v_doc_id, v_doc_number
  from public.bo_save_document(
    'quotation', '82000000-0000-4000-8000-000000000005'::uuid,
    'aaaa0001-0000-4000-8000-000000000001'::uuid,
    0, current_date + 7, null, 'Updated quote',
    $json$[{"item_type":"material","description":"Updated item","quantity":2,"unit_price":250}]$json$::jsonb
  );
  perform public._test_assert(v_doc_number = 'QT-1005', 'bo_save_document must keep the existing quote number');
  select count(*) into v_count from public.document_items
  where quotation_id = '82000000-0000-4000-8000-000000000005'::uuid;
  perform public._test_assert(v_count = 1, 'bo_save_document update must replace quotation line items');
  select subtotal into v_value from public.quotations
  where id = '82000000-0000-4000-8000-000000000005'::uuid;
  perform public._test_assert(v_value::numeric = 500, 'bo_save_document update must recalculate subtotal');

  -- Job creation from a service request.
  select * into v_job
  from public.bo_create_job(
    'aaaa0001-0000-4000-8000-000000000001'::uuid,
    'Electrical Repairs',
    '70000000-0000-4000-8000-000000000001'::uuid,
    '81000000-0000-4000-8000-000000000001'::uuid,
    'Fix wiring', 'Nairobi', '-1.2, 36.8', current_date,
    1000, 400, 200, 'internal note'
  );
  perform public._test_assert(
    v_job.id is not null and v_job.job_number like 'JOB-%'
    and v_job.status = 'assigned'
    and v_job.technician_id = '70000000-0000-4000-8000-000000000001'::uuid
    and v_job.job_price = 1000,
    'bo_create_job must create an assigned job with a generated number'
  );

  select status, job_price, electrician_name
    into v_quote_status, v_request_price, v_value
  from public.service_requests
  where id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_quote_status = 'assigned', 'bo_create_job must update the linked request status');
  perform public._test_assert(v_request_price = 1000, 'bo_create_job must copy the job price to the linked request');
  perform public._test_assert(v_value = 'Tech One', 'bo_create_job must copy the technician name to the linked request');

  select count(*) into v_count from public.notifications
  where type = 'job' and title = 'New job created' and body like v_job.job_number || '%';
  perform public._test_assert(v_count = 1, 'bo_create_job must notify the administrator');

  perform public._test_error_code(
    $q$select * from public.bo_create_job(
      'aaaa0001-0000-4000-8000-000000000001'::uuid, 'Electrical Repairs',
      null, '81000000-0000-4000-8000-000000000001'::uuid, 'Duplicate', 'Nairobi',
      null, current_date, 500, 0, 0, null
    )$q$,
    'P0001',
    'bo_create_job must reject a request already linked to a job'
  );
  perform public._test_error_code(
    $q$select * from public.bo_create_job(
      'bbbb0001-0000-4000-8000-000000000001'::uuid, 'Electrical Repairs',
      null, '81000000-0000-4000-8000-000000000001'::uuid, 'Wrong customer', 'Nairobi',
      null, current_date, 500, 0, 0, null
    )$q$,
    'P0001',
    'bo_create_job must reject a customer that does not match the request'
  );

  -- Job status updates propagate to the request and stop location sharing.
  insert into public.electrician_locations (request_id, lat, lng, sharing_enabled)
  values ('81000000-0000-4000-8000-000000000001'::uuid, -1.2, 36.8, true);

  select * into v_job2 from public.bo_update_job_status(v_job.id, 'in_progress');
  perform public._test_assert(v_job2.status = 'in_progress', 'bo_update_job_status must update the job');
  select status into v_quote_status from public.service_requests
  where id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_quote_status = 'in_progress', 'bo_update_job_status must mirror request status');

  select * into v_job2 from public.bo_update_job_status(v_job.id, 'completed');
  perform public._test_assert(v_job2.status = 'completed', 'bo_update_job_status must complete the job');
  select status into v_quote_status from public.service_requests
  where id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_quote_status = 'completed', 'completion must mirror to the request');
  select sharing_enabled into v_value from public.electrician_locations
  where request_id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_value = 'false', 'completion must disable electrician location sharing');

  perform public._test_error_code(
    $q$select * from public.bo_update_job_status(
      '00000000-0000-4000-8000-000000000001'::uuid, 'bogus'
    )$q$,
    'P0001',
    'bo_update_job_status must reject an invalid status'
  );

  -- Payment recording: partial, overpayment guard, completion and edge cases.
  select * into v_payment
  from public.bo_record_service_request_payment(
    '93000000-0000-4000-8000-000000000002'::uuid,
    '81000000-0000-4000-8000-000000000001'::uuid,
    400, '2026-02-10', 'mpesa', 'MPESA-777', 'deposit'
  );
  perform public._test_assert(
    v_payment.amount = 400
    and v_payment.notes like '%Method: mpesa%'
    and v_payment.notes like '%Reference: MPESA-777%'
    and v_payment.notes like '%deposit%',
    'bo_record_service_request_payment must store payment metadata'
  );
  select amount_paid, payment_status into v_invoice.amount_paid, v_quote_status
  from public.service_requests
  where id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(
    v_invoice.amount_paid = 400 and v_quote_status = 'partial',
    'partial payment must update request balance and status'
  );

  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000003'::uuid,
      '81000000-0000-4000-8000-000000000001'::uuid, 700,
      '2026-02-11', 'mpesa', 'MPESA-OVER', null
    )$q$,
    'P0001',
    'payment must not exceed the outstanding balance'
  );
  select count(*) into v_count from public.payment_history
  where service_request_id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_count = 1, 'rejected overpayment must not insert a payment row');

  select * into v_payment
  from public.bo_record_service_request_payment(
    '93000000-0000-4000-8000-000000000004'::uuid,
    '81000000-0000-4000-8000-000000000001'::uuid,
    600, '2026-02-12', 'bank_transfer', 'BANK-1', 'balance'
  );
  perform public._test_assert(v_payment.amount = 600, 'final payment must be recorded');
  select amount_paid, payment_status into v_invoice.amount_paid, v_quote_status
  from public.service_requests
  where id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(
    v_invoice.amount_paid = 1000 and v_quote_status = 'paid',
    'full payment must mark the request paid'
  );
  select count(*) into v_count from public.payment_history
  where service_request_id = '81000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_count = 2, 'both payments must be stored');

  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000005'::uuid,
      '81000000-0000-4000-8000-000000000001'::uuid, 1,
      '2026-02-13', 'mpesa', 'X', null
    )$q$,
    'P0001',
    'payment on a fully paid request must be rejected'
  );
  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000006'::uuid,
      '81000000-0000-4000-8000-000000000002'::uuid, 100,
      '2026-02-13', 'mpesa', 'X', null
    )$q$,
    'P0001',
    'payment on a cancelled request must be rejected'
  );
  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000007'::uuid,
      '81000000-0000-4000-8000-000000000003'::uuid, 100,
      '2026-02-13', 'mpesa', 'X', null
    )$q$,
    'P0001',
    'payment without a positive job price must be rejected'
  );
  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000008'::uuid,
      '81000000-0000-4000-8000-000000000003'::uuid, 100,
      '2026-02-13', 'crypto', 'X', null
    )$q$,
    '22023',
    'unsupported payment method must be rejected'
  );
  perform public._test_error_code(
    $q$select * from public.bo_record_service_request_payment(
      '93000000-0000-4000-8000-000000000009'::uuid,
      '81000000-0000-4000-8000-000000000003'::uuid, 0,
      '2026-02-13', 'mpesa', 'X', null
    )$q$,
    '22023',
    'non-positive payment amount must be rejected'
  );

  -- Quotation conversion to invoice copies line items and locks the quote.
  select * into v_created_id, v_created_number
  from public.bo_convert_quotation('82000000-0000-4000-8000-000000000001'::uuid, 'invoice');
  perform public._test_assert(
    v_created_number like 'INV-%',
    'bo_convert_quotation invoice target must generate an invoice number'
  );
  select * into v_invoice from public.invoices where id = v_created_id;
  perform public._test_assert(
    v_invoice.quotation_id = '82000000-0000-4000-8000-000000000001'::uuid
    and v_invoice.customer_id = 'aaaa0001-0000-4000-8000-000000000001'::uuid
    and v_invoice.total = 1160
    and v_invoice.status = 'unpaid',
    'converted invoice must copy quotation totals and links'
  );
  select count(*) into v_count from public.document_items where invoice_id = v_created_id;
  perform public._test_assert(v_count = 2, 'converted invoice must copy all quotation items');
  select status into v_quote_status from public.quotations
  where id = '82000000-0000-4000-8000-000000000001'::uuid;
  perform public._test_assert(v_quote_status = 'converted', 'converted quotation must be marked converted');

  perform public._test_error_code(
    $q$select * from public.bo_convert_quotation(
      '82000000-0000-4000-8000-000000000001'::uuid, 'invoice'
    )$q$,
    'P0001',
    'already converted quotation must be rejected'
  );

  -- Quotation conversion to job links the quotation and notifies admin.
  select * into v_created_id, v_created_number
  from public.bo_convert_quotation('82000000-0000-4000-8000-000000000002'::uuid, 'job');
  perform public._test_assert(
    v_created_number like 'JOB-%',
    'bo_convert_quotation job target must generate a job number'
  );
  select * into v_job from public.jobs where id = v_created_id;
  perform public._test_assert(
    v_job.quotation_id = '82000000-0000-4000-8000-000000000002'::uuid
    and v_job.customer_id = 'aaaa0001-0000-4000-8000-000000000001'::uuid
    and v_job.job_price = 500
    and v_job.status = 'quoted'
    and v_job.description like '%Converted from quotation QT-1002%'
    and v_job.description like '%Second quote notes%',
    'converted job must link the quotation and copy totals/notes'
  );
  select count(*) into v_count from public.notifications
  where type = 'job' and title = 'Job created from quotation'
    and body like v_created_number || '%';
  perform public._test_assert(v_count = 1, 'quotation-to-job conversion must notify the administrator');

  perform public._test_error_code(
    $q$select * from public.bo_convert_quotation(
      '82000000-0000-4000-8000-000000000003'::uuid, 'invoice'
    )$q$,
    'P0001',
    'rejected quotation must not be converted'
  );
  perform public._test_error_code(
    $q$select * from public.bo_convert_quotation(
      '82000000-0000-4000-8000-000000000004'::uuid, 'job'
    )$q$,
    'P0001',
    'quotation without items must not be converted'
  );
  perform public._test_error_code(
    $q$select * from public.bo_convert_quotation(
      '82000000-0000-4000-8000-000000000005'::uuid, 'receipt'
    )$q$,
    'P0001',
    'invalid conversion target must be rejected'
  );
end $do$;

reset role;
reset request.headers;
reset request.jwt.claims;

rollback;

select 'admin operations tests passed' as result;
