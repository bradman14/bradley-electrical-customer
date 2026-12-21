-- Postflight catalog assertions against the real migrated database.

select public._test_assert(
  exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.bo_edge_claim_customer_request(uuid,text,uuid)')
      and p.prosecdef
      and p.proconfig @> array['search_path=""']
  ),
  'bo_edge_claim_customer_request must be SECURITY DEFINER with an empty search_path'
);

select public._test_assert(
  not has_function_privilege('anon', 'public.bo_edge_claim_customer_request(uuid,text,uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.bo_edge_claim_customer_request(uuid,text,uuid)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.bo_edge_claim_customer_request(uuid,text,uuid)', 'EXECUTE'),
  'claim RPC execute privileges must be service_role only'
);

select public._test_assert(
  exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.bo_force_service_request_ownership()')
      and p.prosecdef
      and p.proconfig @> array['search_path=""']
  ),
  'ownership trigger function must be SECURITY DEFINER with an empty search_path'
);

select public._test_assert(
  exists (
    select 1 from pg_trigger t
    where t.tgname = 'bo_force_service_request_ownership'
      and t.tgrelid = 'public.service_requests'::regclass
      and not t.tgisinternal
      and t.tgenabled <> 'D'
      and (t.tgtype & 7) = 7
  ),
  'ownership trigger must be enabled, row-level, BEFORE INSERT'
);

select public._test_assert(
  exists (
    select 1 from pg_trigger t
    where t.tgname = 'bo_create_customer_from_service_request'
      and t.tgrelid = 'public.service_requests'::regclass
      and t.tgenabled <> 'D'
      and (t.tgtype & 7) = 5
  ),
  'customer sync trigger must be enabled row-level AFTER INSERT'
);

select public._test_assert(
  not has_schema_privilege('anon', 'private', 'USAGE')
  and not has_schema_privilege('authenticated', 'private', 'USAGE'),
  'anon and authenticated must not have USAGE on private schema'
);

select public._test_assert(
  not has_table_privilege('anon', 'private.bo_edge_proxy_nonces', 'SELECT')
  and not has_table_privilege('authenticated', 'private.bo_edge_proxy_nonces', 'SELECT')
  and not has_table_privilege('anon', 'private.bo_edge_rate_limits', 'SELECT')
  and not has_table_privilege('authenticated', 'private.bo_edge_rate_limits', 'SELECT'),
  'edge proxy/rate-limit tables must be inaccessible to client roles'
);

select public._test_assert(
  (select relrowsecurity from pg_class where oid = 'private.bo_edge_proxy_nonces'::regclass)
  and (select relrowsecurity from pg_class where oid = 'private.bo_edge_rate_limits'::regclass),
  'edge proxy/rate-limit tables must have RLS enabled'
);

select public._test_assert(
  not has_table_privilege('anon', 'public.service_requests', 'INSERT')
  and not has_table_privilege('authenticated', 'public.service_requests', 'INSERT')
  and not has_table_privilege('anon', 'public.service_requests', 'DELETE')
  and not has_table_privilege('authenticated', 'public.service_requests', 'DELETE')
  and not has_table_privilege('anon', 'public.service_requests', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'public.service_requests', 'TRUNCATE')
  and not has_table_privilege('anon', 'public.service_requests', 'REFERENCES')
  and not has_table_privilege('authenticated', 'public.service_requests', 'REFERENCES')
  and not has_table_privilege('anon', 'public.service_requests', 'TRIGGER')
  and not has_table_privilege('authenticated', 'public.service_requests', 'TRIGGER')
  and not has_table_privilege('anon', 'public.service_requests', 'MAINTAIN')
  and not has_table_privilege('authenticated', 'public.service_requests', 'MAINTAIN'),
  'client roles must not have table-level write privileges on service_requests'
);

select public._test_assert(
  not has_column_privilege('anon', 'public.service_requests', 'phone', 'INSERT')
  and not has_column_privilege('authenticated', 'public.service_requests', 'phone', 'INSERT')
  and not has_column_privilege('anon', 'public.service_requests', 'access_token', 'INSERT')
  and not has_column_privilege('authenticated', 'public.service_requests', 'access_token', 'INSERT')
  and not has_column_privilege('anon', 'public.service_requests', 'photo_paths', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.service_requests', 'photo_paths', 'UPDATE'),
  'client roles must not have booking INSERT or photo_paths UPDATE column privileges'
);

select public._test_assert(
  has_column_privilege('authenticated', 'public.service_requests', 'status', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'job_price', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'amount_paid', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'payment_status', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'customer_notes', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'customer_id', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'electrician_name', 'UPDATE')
  and has_column_privilege('authenticated', 'public.service_requests', 'updated_at', 'UPDATE'),
  'Power-Pilot admin column-level update grants must be preserved'
);

select public._test_assert(
  not has_table_privilege('anon', 'public.request_messages', 'INSERT')
  and not has_table_privilege('anon', 'public.request_messages', 'UPDATE')
  and not has_table_privilege('anon', 'public.request_messages', 'DELETE')
  and not has_table_privilege('anon', 'public.electrician_locations', 'INSERT')
  and not has_table_privilege('anon', 'public.electrician_locations', 'UPDATE')
  and not has_table_privilege('anon', 'public.electrician_locations', 'DELETE'),
  'anon must have no direct message/location writes'
);

select public._test_assert(
  has_table_privilege('authenticated', 'public.request_messages', 'INSERT')
  and has_table_privilege('authenticated', 'public.request_messages', 'UPDATE')
  and has_table_privilege('authenticated', 'public.request_messages', 'DELETE')
  and has_table_privilege('authenticated', 'public.electrician_locations', 'INSERT')
  and has_table_privilege('authenticated', 'public.electrician_locations', 'UPDATE')
  and has_table_privilege('authenticated', 'public.electrician_locations', 'DELETE'),
  'authenticated admin message/location grants must be preserved'
);

select public._test_assert(
  not has_table_privilege('anon', 'storage.objects', 'INSERT')
  and not has_table_privilege('authenticated', 'storage.objects', 'INSERT'),
  'client roles must not have direct storage.objects INSERT'
);

select public._test_assert(
  has_table_privilege('authenticated', 'storage.objects', 'SELECT')
  and has_table_privilege('anon', 'storage.objects', 'SELECT'),
  'photo read grants must remain for token-scoped and admin read policies'
);

select public._test_assert(
  not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename in ('service_requests', 'request_messages', 'electrician_locations')
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and roles && array['public', 'anon', 'authenticated']::name[]
      and not (
        (tablename = 'service_requests' and policyname = 'bo_admin_update_service_requests' and cmd = 'UPDATE')
        or (tablename = 'request_messages' and policyname = 'bo_admin_manage_request_messages' and cmd = 'ALL')
        or (tablename = 'electrician_locations' and policyname = 'bo_admin_manage_electrician_locations' and cmd = 'ALL')
      )
  ),
  'unexpected customer-facing write policies remain'
);

select public._test_assert(
  not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'service_requests'
      and policyname = 'Admin can update service requests'
  ),
  'legacy admin update policy must be removed'
);

select public._test_assert(
  not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  ),
  'storage.objects must have no client write policies'
);

select public._test_assert(
  exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'service_requests'
      and policyname = 'bo_admin_update_service_requests' and cmd = 'UPDATE'
  )
  and exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'request_messages'
      and policyname = 'bo_admin_manage_request_messages' and cmd = 'ALL'
  )
  and exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'electrician_locations'
      and policyname = 'bo_admin_manage_electrician_locations' and cmd = 'ALL'
  ),
  'Power-Pilot administrator write policies must exist'
);

select public._test_assert(
  (select relrowsecurity from pg_class where oid = 'public.service_requests'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.request_messages'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.electrician_locations'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.customers'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.jobs'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.quotations'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.invoices'::regclass)
  and (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass),
  'RLS must be enabled on customer, admin and storage tables'
);

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.bo_claim_customer_records()',
    'public.bo_claim_request(uuid)',
    'public.bo_customer_portal_data()'
  ] loop
    perform public._test_assert(
      exists (
        select 1 from pg_proc p
        where p.oid = to_regprocedure(fn) and p.prosecdef
      ),
      fn || ' must be SECURITY DEFINER'
    );
    perform public._test_assert(
      has_function_privilege('authenticated', fn, 'EXECUTE')
      and not has_function_privilege('anon', fn, 'EXECUTE'),
      fn || ' execute privileges must be authenticated-only'
    );
  end loop;
end $$;

select public._test_assert(
  has_function_privilege('service_role', 'public.bo_append_customer_photos(uuid,text,text[])', 'EXECUTE')
  and not has_function_privilege('anon', 'public.bo_append_customer_photos(uuid,text,text[])', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.bo_append_customer_photos(uuid,text,text[])', 'EXECUTE')
  and has_function_privilege('service_role', 'public.bo_consume_edge_proxy_nonce(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.bo_consume_edge_proxy_nonce(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.bo_consume_edge_proxy_nonce(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.bo_consume_edge_rate_limits(jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.bo_consume_edge_rate_limits(jsonb)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.bo_consume_edge_rate_limits(jsonb)', 'EXECUTE'),
  'Edge service-role RPCs must be service_role-only'
);

select public._test_assert(
  has_sequence_privilege('authenticated', 'public.bo_quote_number_seq', 'USAGE')
  and has_sequence_privilege('authenticated', 'public.bo_invoice_number_seq', 'USAGE')
  and has_sequence_privilege('authenticated', 'public.bo_job_number_seq', 'USAGE')
  and not has_sequence_privilege('anon', 'public.bo_quote_number_seq', 'USAGE')
  and not has_sequence_privilege('anon', 'public.bo_invoice_number_seq', 'USAGE')
  and not has_sequence_privilege('anon', 'public.bo_job_number_seq', 'USAGE'),
  'document/job sequences must be usable by authenticated admin RPCs only'
);

select 'catalog postflight tests passed' as result;
