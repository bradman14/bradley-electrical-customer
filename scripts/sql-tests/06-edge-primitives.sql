-- Edge API database primitives: rate limits, proxy nonce replay protection,
-- customer photo attachment, and photo bucket configuration.

begin;

insert into storage.buckets (id, name, public)
values ('service-photos', 'service-photos', false)
on conflict (id) do nothing;

insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, status
) values
  (
    'a6000000-0000-4000-8000-000000000001', 'Photo Customer', '254760000001',
    'Electrical Repairs', 'House', 'Nairobi',
    'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6', 'received'
  ),
  (
    'a6000000-0000-4000-8000-000000000002', 'Full Photo Customer', '254760000002',
    'Electrical Repairs', 'House', 'Nairobi',
    'b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6', 'received'
  );

update public.service_requests
set photo_paths = array[
  'a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000001.jpg',
  'a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000002.jpg',
  'a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003.jpg',
  'a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000004.jpg'
]
where id = 'a6000000-0000-4000-8000-000000000002';

-- ---------------------------------------------------------------------------
-- Client roles cannot execute the Edge-only security RPCs.
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"role":"anon"}';
set local role anon;

do $$
begin
  perform public._test_denied(
    $q$select public.bo_consume_edge_proxy_nonce('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$,
    'anon must not execute the proxy nonce RPC'
  );
  perform public._test_denied(
    $q$select public.bo_consume_edge_rate_limits('[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":60}]'::jsonb)$q$,
    'anon must not execute the rate-limit RPC'
  );
  perform public._test_denied(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array['a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg']
    )$q$,
    'anon must not execute the photo append RPC'
  );
end $$;

reset role;

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
begin
  perform public._test_denied(
    $q$select public.bo_consume_edge_proxy_nonce('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$,
    'authenticated must not execute the proxy nonce RPC'
  );
  perform public._test_denied(
    $q$select public.bo_consume_edge_rate_limits('[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":60}]'::jsonb)$q$,
    'authenticated must not execute the rate-limit RPC'
  );
  perform public._test_denied(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array['a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg']
    )$q$,
    'authenticated must not execute the photo append RPC'
  );
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- service_role security primitives.
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;

do $$
declare
  v_result jsonb;
  v_flag boolean;
  v_count integer;
  v_paths text[];
begin
  -- Proxy nonce: format validation, first-use success, replay rejection.
  perform public._test_error_code(
    $q$select public.bo_consume_edge_proxy_nonce('not-a-hex-hash')$q$,
    '22023',
    'proxy nonce must reject a malformed hash'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_proxy_nonce(null)$q$,
    '22023',
    'proxy nonce must reject a null hash'
  );
  v_flag := public.bo_consume_edge_proxy_nonce(repeat('ab', 32));
  perform public._test_assert(v_flag, 'first proxy nonce use must succeed');
  v_flag := public.bo_consume_edge_proxy_nonce(repeat('ab', 32));
  perform public._test_assert(not v_flag, 'replayed proxy nonce must be rejected');
  v_flag := public.bo_consume_edge_proxy_nonce(repeat('cd', 32));
  perform public._test_assert(v_flag, 'distinct proxy nonce must succeed');

  -- Rate limits: validation failures.
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(null)$q$,
    '22023',
    'rate limit must reject null input'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits('[]'::jsonb)$q$,
    '22023',
    'rate limit must reject an empty check array'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":60},
        {"scope":"photo_ip","key_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","limit_count":10,"window_seconds":60},
        {"scope":"message_ip","key_hash":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","limit_count":10,"window_seconds":60}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject more than two checks'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":60},
        {"scope":"booking_ip","key_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","limit_count":10,"window_seconds":60}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject duplicate scopes'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"unknown_scope","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":60}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject an unknown scope'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"short","limit_count":10,"window_seconds":60}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject a malformed key hash'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":0,"window_seconds":60}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject a zero limit'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":1001,"window_seconds":60}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject a limit above 1000'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":0}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject a zero window'
  );
  perform public._test_error_code(
    $q$select public.bo_consume_edge_rate_limits(
      '[{"scope":"booking_ip","key_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","limit_count":10,"window_seconds":86401}]'::jsonb
    )$q$,
    '22023',
    'rate limit must reject a window above 86400 seconds'
  );

  -- Rate limits: allowed until limit exceeded, then retry_after > 0.
  v_result := public.bo_consume_edge_rate_limits(
    '[{"scope":"booking_ip","key_hash":"1111111111111111111111111111111111111111111111111111111111111111","limit_count":2,"window_seconds":3600}]'::jsonb
  );
  perform public._test_assert(
    (v_result ->> 'allowed')::boolean and (v_result ->> 'retry_after')::integer = 0,
    'first rate-limit hit must be allowed'
  );
  v_result := public.bo_consume_edge_rate_limits(
    '[{"scope":"booking_ip","key_hash":"1111111111111111111111111111111111111111111111111111111111111111","limit_count":2,"window_seconds":3600}]'::jsonb
  );
  perform public._test_assert(
    (v_result ->> 'allowed')::boolean,
    'second rate-limit hit at the limit must be allowed'
  );
  v_result := public.bo_consume_edge_rate_limits(
    '[{"scope":"booking_ip","key_hash":"1111111111111111111111111111111111111111111111111111111111111111","limit_count":2,"window_seconds":3600}]'::jsonb
  );
  perform public._test_assert(
    not (v_result ->> 'allowed')::boolean and (v_result ->> 'retry_after')::integer > 0,
    'third rate-limit hit above the limit must be denied with retry_after'
  );

  -- Multiple checks: the over-limit check denies the request, both counters advance.
  v_result := public.bo_consume_edge_rate_limits(
    '[{"scope":"message_ip","key_hash":"2222222222222222222222222222222222222222222222222222222222222222","limit_count":5,"window_seconds":3600},
      {"scope":"access_token_ip","key_hash":"3333333333333333333333333333333333333333333333333333333333333333","limit_count":1,"window_seconds":3600}]'::jsonb
  );
  perform public._test_assert((v_result ->> 'allowed')::boolean, 'multi-check first request must be allowed');

  v_result := public.bo_consume_edge_rate_limits(
    '[{"scope":"message_ip","key_hash":"2222222222222222222222222222222222222222222222222222222222222222","limit_count":5,"window_seconds":3600},
      {"scope":"access_token_ip","key_hash":"3333333333333333333333333333333333333333333333333333333333333333","limit_count":1,"window_seconds":3600}]'::jsonb
  );
  perform public._test_assert(
    not (v_result ->> 'allowed')::boolean,
    'multi-check request must be denied when any check exceeds its limit'
  );

  -- Photo append: validation, token enforcement, append, duplicates, limit.
  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid, null,
      array['a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg']
    )$q$,
    '22023',
    'photo append must reject a null token'
  );
  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      '{}'::text[]
    )$q$,
    '22023',
    'photo append must reject an empty path array'
  );
  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array[
        'a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg',
        'a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg'
      ]
    )$q$,
    '22023',
    'photo append must reject duplicate paths in one request'
  );
  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array['a6000000-0000-4000-8000-000000000002/11111111-1111-4111-8111-111111111111.jpg']
    )$q$,
    '22023',
    'photo append must reject a path for another request folder'
  );
  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array['a6000000-0000-4000-8000-000000000001/../escape.jpg']
    )$q$,
    '22023',
    'photo append must reject path traversal and invalid names'
  );
  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      array['a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg']
    )$q$,
    '42501',
    'photo append must reject a wrong request token'
  );

  perform public._test_assert(
    public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array[
        'a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg',
        'a6000000-0000-4000-8000-000000000001/22222222-2222-4222-8222-222222222222.png'
      ]
    ),
    'valid photo append must succeed'
  );
  select photo_paths into v_paths
  from public.service_requests
  where id = 'a6000000-0000-4000-8000-000000000001';
  perform public._test_assert(
    cardinality(v_paths) = 2,
    'photo append must store both paths'
  );

  perform public._test_error_code(
    $q$select public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000001'::uuid,
      'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6',
      array['a6000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.jpg']
    )$q$,
    '23505',
    'photo append must reject a path already attached to the request'
  );

  -- Over-limit append returns false and leaves the existing paths intact.
  perform public._test_assert(
    not public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000002'::uuid,
      'b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6',
      array[
        'a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000005.jpg',
        'a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000006.jpg'
      ]
    ),
    'photo append above the five-photo limit must return false'
  );
  select cardinality(photo_paths) into v_count
  from public.service_requests
  where id = 'a6000000-0000-4000-8000-000000000002';
  perform public._test_assert(v_count = 4, 'over-limit photo append must not modify stored paths');

  perform public._test_assert(
    public.bo_append_customer_photos(
      'a6000000-0000-4000-8000-000000000002'::uuid,
      'b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6b6',
      array['a6000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000005.jpg']
    ),
    'photo append up to the five-photo limit must succeed'
  );
  select cardinality(photo_paths) into v_count
  from public.service_requests
  where id = 'a6000000-0000-4000-8000-000000000002';
  perform public._test_assert(v_count = 5, 'request must hold exactly five photos at the limit');
end $$;

reset role;

-- Photo bucket configuration remains private with size/MIME restrictions.
do $$
declare
  v_bucket storage.buckets%rowtype;
begin
  select * into v_bucket from storage.buckets where id = 'service-photos';
  perform public._test_assert(v_bucket.id is not null, 'service-photos bucket must exist');
  perform public._test_assert(not v_bucket.public, 'service-photos bucket must remain private');
  perform public._test_assert(
    v_bucket.file_size_limit = 5242880,
    'service-photos bucket must enforce the 5 MiB limit'
  );
  perform public._test_assert(
    v_bucket.allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']::text[]
    and cardinality(v_bucket.allowed_mime_types) = 3,
    'service-photos bucket must allow only jpeg/png/webp'
  );
end $$;

reset request.jwt.claims;

rollback;

select 'edge primitive tests passed' as result;
