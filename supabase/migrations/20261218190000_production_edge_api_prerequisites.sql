-- Production API prerequisites: replay protection, persistent rate limits,
-- and safe customer photo-path attachment. This migration does not alter
-- customer data rows; it may discard obsolete private rate-limit counters.
create schema if not exists private;

-- The customer portal RPCs are replaced with SECURITY DEFINER implementations
-- by Power-Pilot 20261218090000, so the authenticated role must not retain
-- USAGE on schema private. Fail if the required portal migration has not run:
-- leaving the older SECURITY INVOKER wrappers in place while revoking this
-- privilege would break portal calls with "permission denied for schema private".
do $$
begin
  if to_regprocedure('public.bo_claim_customer_records()') is null
     or to_regprocedure('public.bo_claim_request(uuid)') is null
     or to_regprocedure('public.bo_customer_portal_data()') is null
     or not exists (
       select 1
       from pg_proc p
       where p.oid = to_regprocedure('public.bo_claim_customer_records()')
         and p.prosecdef
     )
     or not exists (
       select 1
       from pg_proc p
       where p.oid = to_regprocedure('public.bo_claim_request(uuid)')
         and p.prosecdef
     )
     or not exists (
       select 1
       from pg_proc p
       where p.oid = to_regprocedure('public.bo_customer_portal_data()')
         and p.prosecdef
     ) then
    raise exception 'Power-Pilot migration 20261218090000 must be applied before this migration so the customer portal RPCs are SECURITY DEFINER.';
  end if;
end $$;

revoke all on schema private from public, anon, authenticated;

create table if not exists private.bo_edge_proxy_nonces (
  nonce_hash bytea primary key,
  expires_at timestamptz not null,
  constraint bo_edge_proxy_nonces_nonce_hash_check check (octet_length(nonce_hash) = 32)
);
create index if not exists bo_edge_proxy_nonces_expires_at_idx on private.bo_edge_proxy_nonces (expires_at);

create table if not exists private.bo_edge_rate_limits (
  scope text not null,
  key_hash bytea not null,
  window_id bigint not null,
  hits bigint not null,
  expires_at timestamptz not null,
  constraint bo_edge_rate_limits_pkey primary key (scope, key_hash),
  constraint bo_edge_rate_limits_hits_check check (hits > 0),
  constraint bo_edge_rate_limits_key_hash_check check (octet_length(key_hash) = 32),
  constraint bo_edge_rate_limits_scope_check check (
    scope in (
      'booking_ip',
      'photo_ip',
      'access_token_ip',
      'message_ip',
      'customer_claim_ip',
      'customer_account_ip'
    )
  )
);
create index if not exists bo_edge_rate_limits_expires_at_idx on private.bo_edge_rate_limits (expires_at);

alter table private.bo_edge_rate_limits
  drop constraint if exists bo_edge_rate_limits_scope_check;
delete from private.bo_edge_rate_limits
where scope not in (
  'booking_ip',
  'photo_ip',
  'access_token_ip',
  'message_ip',
  'customer_claim_ip',
  'customer_account_ip'
);
alter table private.bo_edge_rate_limits
  add constraint bo_edge_rate_limits_scope_check check (
    scope in (
      'booking_ip',
      'photo_ip',
      'access_token_ip',
      'message_ip',
      'customer_claim_ip',
      'customer_account_ip'
    )
  );

alter table private.bo_edge_proxy_nonces enable row level security;
alter table private.bo_edge_rate_limits enable row level security;
revoke all on table private.bo_edge_proxy_nonces from public, anon, authenticated;
revoke all on table private.bo_edge_rate_limits from public, anon, authenticated;

create or replace function public.bo_consume_edge_proxy_nonce(p_nonce_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
  v_inserted boolean;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_nonce_hash is null or p_nonce_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid proxy nonce.' using errcode = '22023';
  end if;
  with expired as (
    select ctid from private.bo_edge_proxy_nonces
    where expires_at <= v_now order by expires_at limit 100
  )
  delete from private.bo_edge_proxy_nonces n using expired e where n.ctid = e.ctid;
  insert into private.bo_edge_proxy_nonces (nonce_hash, expires_at)
  values (pg_catalog.decode(p_nonce_hash, 'hex'), v_now + interval '2 minutes')
  on conflict (nonce_hash) do nothing
  returning true into v_inserted;
  return coalesce(v_inserted, false);
end;
$function$;

create or replace function public.bo_consume_edge_rate_limits(p_checks jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_check record;
  v_window_id bigint;
  v_hits bigint;
  v_retry_after integer := 0;
  v_allowed boolean := true;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_checks is null or pg_catalog.jsonb_typeof(p_checks) <> 'array'
     or pg_catalog.jsonb_array_length(p_checks) < 1
     or pg_catalog.jsonb_array_length(p_checks) > 2 then
    raise exception 'Invalid rate-limit request.' using errcode = '22023';
  end if;
  if (select pg_catalog.count(distinct x.scope)
      from pg_catalog.jsonb_to_recordset(p_checks) as x(scope text))
      <> pg_catalog.jsonb_array_length(p_checks) then
    raise exception 'Duplicate rate-limit scope.' using errcode = '22023';
  end if;
  with expired as (
    select ctid from private.bo_edge_rate_limits
    where expires_at <= v_now order by expires_at limit 100
  )
  delete from private.bo_edge_rate_limits r using expired e where r.ctid = e.ctid;
  for v_check in
    select x.scope, x.key_hash, x.limit_count, x.window_seconds
    from pg_catalog.jsonb_to_recordset(p_checks)
      as x(scope text, key_hash text, limit_count integer, window_seconds integer)
    order by x.scope, x.key_hash
  loop
    if v_check.scope is null or v_check.key_hash is null or v_check.limit_count is null
       or v_check.window_seconds is null
       or v_check.scope not in (
         'booking_ip',
         'photo_ip',
         'access_token_ip',
         'message_ip',
         'customer_claim_ip',
         'customer_account_ip'
       )
       or v_check.key_hash !~ '^[0-9a-f]{64}$'
       or v_check.limit_count < 1 or v_check.limit_count > 1000
       or v_check.window_seconds < 1 or v_check.window_seconds > 86400 then
      raise exception 'Invalid rate-limit check.' using errcode = '22023';
    end if;
    v_window_id := pg_catalog.floor(pg_catalog.date_part('epoch', v_now) / v_check.window_seconds)::bigint;
    insert into private.bo_edge_rate_limits as current_limit (scope, key_hash, window_id, hits, expires_at)
    values (
      v_check.scope, pg_catalog.decode(v_check.key_hash, 'hex'), v_window_id, 1,
      v_now + pg_catalog.make_interval(secs => v_check.window_seconds + 86400)
    )
    on conflict (scope, key_hash) do update
      set window_id = excluded.window_id,
          hits = case when current_limit.window_id = excluded.window_id then current_limit.hits + 1 else 1 end,
          expires_at = excluded.expires_at
    returning hits into v_hits;
    if v_hits > v_check.limit_count then
      v_allowed := false;
      v_retry_after := greatest(
        v_retry_after,
        v_check.window_seconds - pg_catalog.mod(
          pg_catalog.floor(pg_catalog.date_part('epoch', v_now))::integer,
          v_check.window_seconds
        )
      );
    end if;
  end loop;
  return pg_catalog.jsonb_build_object('allowed', v_allowed, 'retry_after', v_retry_after);
end;
$function$;

create or replace function public.bo_append_customer_photos(p_request_id uuid, p_access_token text, p_photo_paths text[])
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
  v_photo_paths text[];
begin
  if p_request_id is null or p_access_token is null or length(p_access_token) < 32
     or p_photo_paths is null or cardinality(p_photo_paths) < 1 or cardinality(p_photo_paths) > 5
     or exists (
       select 1 from unnest(p_photo_paths) as item(path)
       where item.path is null
         or item.path !~ ('^' || p_request_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
     )
     or (select count(distinct item.path) from unnest(p_photo_paths) as item(path)) <> cardinality(p_photo_paths) then
    raise exception 'Invalid customer photo attachment.' using errcode = '22023';
  end if;
  select photo_paths into v_photo_paths
  from public.service_requests
  where id = p_request_id and access_token = p_access_token
  for update;
  if not found then
    raise exception 'Request not found or access denied.' using errcode = '42501';
  end if;
  v_photo_paths := coalesce(v_photo_paths, '{}'::text[]);
  if cardinality(v_photo_paths) + cardinality(p_photo_paths) > 5 then return false; end if;
  if exists (select 1 from unnest(p_photo_paths) as item(path) where item.path = any(v_photo_paths)) then
    raise exception 'Photo path is already attached.' using errcode = '23505';
  end if;
  update public.service_requests
  set photo_paths = array_cat(v_photo_paths, p_photo_paths), updated_at = now()
  where id = p_request_id;
  return true;
end;
$function$;

revoke all on function public.bo_consume_edge_proxy_nonce(text) from public, anon, authenticated;
revoke all on function public.bo_consume_edge_rate_limits(jsonb) from public, anon, authenticated;
revoke all on function public.bo_append_customer_photos(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.bo_consume_edge_proxy_nonce(text) to service_role;
grant execute on function public.bo_consume_edge_rate_limits(jsonb) to service_role;
grant execute on function public.bo_append_customer_photos(uuid, text, text[]) to service_role;
