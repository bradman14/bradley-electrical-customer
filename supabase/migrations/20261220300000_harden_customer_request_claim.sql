-- Atomic Edge claim path for existing service requests.
--
-- The bo-api Edge Function verifies the customer's Supabase session and calls
-- this service-role-only RPC. The RPC derives the email from auth.users, locks
-- the request row, rejects another owner, and links the verified customer
-- directory records consistently with Power-Pilot's portal claim semantics.
-- This replaces the previous unrestricted service-role UPDATE.

begin;

do $$
begin
  if to_regprocedure('public.bo_claim_request(uuid)') is null
     or not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'service_requests'
         and column_name = 'customer_user_id'
     )
     or not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'service_requests'
         and column_name = 'customer_email'
     )
     or not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'service_requests'
         and column_name = 'customer_id'
     )
     or not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'customers'
         and column_name = 'auth_user_id'
     )
     or not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'customers'
         and column_name = 'email'
     ) then
    raise exception 'Power-Pilot migrations 20261217190000 and 20261218090000 must be applied before this migration.';
  end if;
end $$;

create or replace function public.bo_edge_claim_customer_request(
  p_request_id uuid,
  p_access_token text,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_customer_id uuid;
  v_request public.service_requests%rowtype;
begin
  if p_user_id is null then
    raise exception 'A verified customer account is required.' using errcode = 'PT401';
  end if;

  if p_request_id is null
     or p_access_token is null
     or length(p_access_token) < 32 then
    raise exception 'A valid request ID and access token are required.' using errcode = 'PT400';
  end if;

  -- Never trust a caller-supplied email. Derive it from the verified auth user
  -- and require a confirmed address.
  select lower(trim(u.email))
    into v_email
    from auth.users u
   where u.id = p_user_id
     and u.email_confirmed_at is not null
     and nullif(trim(u.email), '') is not null;

  if v_email is null then
    raise exception 'A verified email address is required to claim this request.' using errcode = 'PT403';
  end if;

  -- Row-level lock serializes concurrent claims. A second claimant waits, then
  -- observes the committed owner and is rejected below.
  select *
    into v_request
    from public.service_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'Service request not found.' using errcode = 'PT404';
  end if;

  if v_request.access_token is distinct from p_access_token then
    raise exception 'Request not found or access denied.' using errcode = 'PT404';
  end if;

  if v_request.customer_user_id is not null
     and v_request.customer_user_id <> p_user_id then
    raise exception 'This request is already linked to another account.' using errcode = 'PT409';
  end if;

  -- Never claim a request whose linked customer directory record already
  -- belongs to a different account. This prevents one portal from gaining a
  -- request/payment link through another customer's record.
  if v_request.customer_id is not null
     and exists (
       select 1
       from public.customers c
       where c.id = v_request.customer_id
         and c.auth_user_id is not null
         and c.auth_user_id <> p_user_id
     ) then
    raise exception 'This request is already linked to another account.' using errcode = 'PT409';
  end if;

  -- Match bo_claim_customer_records(): only unowned directory records whose
  -- saved email exactly matches the verified auth email are linked.
  update public.customers c
     set auth_user_id = p_user_id,
         updated_at = now()
   where c.auth_user_id is null
     and c.email is not null
     and lower(trim(c.email)) = v_email;

  select c.id
    into v_customer_id
    from public.customers c
   where c.auth_user_id = p_user_id
   order by c.created_at asc, c.id asc
   limit 1;

  update public.service_requests
     set customer_user_id = p_user_id,
         customer_email = v_email,
         customer_id = case
           when v_request.customer_id is not null
            and exists (
              select 1
              from public.customers c
              where c.id = v_request.customer_id
                and c.auth_user_id = p_user_id
            )
           then v_request.customer_id
           else v_customer_id
         end
   where id = p_request_id;

  return true;
end;
$$;

revoke all on function public.bo_edge_claim_customer_request(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.bo_edge_claim_customer_request(uuid, text, uuid)
  to service_role;

-- Tighten Power-Pilot's authenticated direct-claim RPC with the same
-- cross-account guard. Without this, a request linked to another account's
-- customer directory record could be claimed through a known access token and
-- expose its payment history to both portal accounts.
create or replace function public.bo_claim_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_token text;
  v_customer_id uuid;
  v_request public.service_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select lower(trim(u.email))
    into v_email
    from auth.users u
   where u.id = v_uid
     and u.email_confirmed_at is not null
     and nullif(trim(u.email), '') is not null;

  if v_email is null then
    raise exception 'A verified email address is required to link this request.' using errcode = '42501';
  end if;

  v_token := current_setting('request.headers', true)::json ->> 'bo_access_token';
  if v_token is null or length(v_token) < 32 then
    raise exception 'The private request token is required to link this request.' using errcode = '42501';
  end if;

  select * into v_request
    from public.service_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'Service request not found';
  end if;
  if v_request.access_token is distinct from v_token then
    raise exception 'Request access denied.' using errcode = '42501';
  end if;
  if v_request.customer_user_id is not null
     and v_request.customer_user_id <> v_uid then
    raise exception 'This request is already linked to another account.' using errcode = '42501';
  end if;
  if v_request.customer_id is not null
     and exists (
       select 1
       from public.customers c
       where c.id = v_request.customer_id
         and c.auth_user_id is not null
         and c.auth_user_id <> v_uid
     ) then
    raise exception 'This request is already linked to another account.' using errcode = '42501';
  end if;

  select c.id
    into v_customer_id
    from public.customers c
   where c.auth_user_id = v_uid
   order by c.created_at asc, c.id asc
   limit 1;

  update public.service_requests
     set customer_user_id = v_uid,
         customer_email = v_email,
         customer_id = case
           when v_request.customer_id is not null
            and exists (
              select 1
              from public.customers c
              where c.id = v_request.customer_id
                and c.auth_user_id = v_uid
            )
           then v_request.customer_id
           else v_customer_id
         end
   where id = p_request_id;

  return true;
end;
$$;

revoke all on function public.bo_claim_request(uuid) from public, anon;
grant execute on function public.bo_claim_request(uuid) to authenticated;

do $$
begin
  if to_regprocedure('public.bo_edge_claim_customer_request(uuid, text, uuid)') is null
     or not exists (
       select 1
       from pg_proc p
       where p.oid = to_regprocedure('public.bo_edge_claim_customer_request(uuid, text, uuid)')
         and p.prosecdef
     ) then
    raise exception 'Edge customer claim RPC is missing or not SECURITY DEFINER after migration.';
  end if;

  if has_function_privilege('anon', 'public.bo_edge_claim_customer_request(uuid, text, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.bo_edge_claim_customer_request(uuid, text, uuid)', 'EXECUTE') then
    raise exception 'Edge customer claim RPC must not be executable by client roles.';
  end if;

  if not has_function_privilege('service_role', 'public.bo_edge_claim_customer_request(uuid, text, uuid)', 'EXECUTE') then
    raise exception 'Edge customer claim RPC must be executable by service_role.';
  end if;

  if to_regprocedure('public.bo_claim_request(uuid)') is null
     or not exists (
       select 1
       from pg_proc p
       where p.oid = to_regprocedure('public.bo_claim_request(uuid)')
         and p.prosecdef
     )
     or not has_function_privilege('authenticated', 'public.bo_claim_request(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.bo_claim_request(uuid)', 'EXECUTE') then
    raise exception 'Authenticated request claim RPC must remain SECURITY DEFINER and authenticated-only.';
  end if;
end $$;

commit;
