-- Reconcile direct customer writes after the Power-Pilot admin/portal hardening
-- migrations (20261217190000 and 20261218090000). Power-Pilot re-grants direct
-- anon/authenticated booking, message, and photo-update privileges; remove the
-- customer-facing mutation surfaces so bookings, messages, and photo attachment
-- remain Edge/bo-api only (Turnstile + rate limits). Preserve Power-Pilot admin
-- SELECT/UPDATE access, admin chat/location operations, and the portal RPCs.

begin;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'service_requests'
      and column_name = 'customer_id'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'jobs'
      and column_name = 'quotation_id'
  ) or to_regprocedure('public.bo_force_service_request_ownership()') is null then
    raise exception 'Power-Pilot migrations 20261217190000 and 20261218090000 must be applied before this migration.';
  end if;
end $$;

-- Remove the legacy production-only admin update policy that is superseded by
-- Power-Pilot's bo_admin_update_service_requests policy. Keeping both would
-- leave an unexpected write policy for the postflight assertion below.
drop policy if exists "Admin can update service requests" on public.service_requests;

-- Remove direct customer booking policies, including legacy token policies.
drop policy if exists "Public can submit service requests" on public.service_requests;
drop policy if exists "customer_accounts_create_own_requests" on public.service_requests;
drop policy if exists "token_insert_own_request" on public.service_requests;

-- Remove direct customer photo-update policies.
drop policy if exists "customer_token_can_update_own_photos" on public.service_requests;
drop policy if exists "token_update_own_request" on public.service_requests;

-- Remove the legacy token-authorized direct delete policy. Requests are deleted
-- only by trusted server/admin processes after business rules are checked.
drop policy if exists "token_delete_own_request" on public.service_requests;

-- Prevent direct service-request creation at both table and column level.
revoke insert on table public.service_requests from public, anon, authenticated;

revoke insert (
  customer_name,
  phone,
  service,
  property_type,
  location,
  problem,
  latitude,
  longitude,
  reference,
  access_token
) on public.service_requests from public, anon, authenticated;

-- Close direct deletion and other table-level write privileges. DELETE is
-- table-level only; INSERT/UPDATE column checks are handled below.
revoke delete on table public.service_requests from public, anon, authenticated;
revoke truncate, references, trigger, maintain on table public.service_requests from public, anon, authenticated;

-- Keep authenticated admin updates limited to Power-Pilot's intended columns.
-- photo_paths is not an admin field and must never be writable by customers.
revoke update on table public.service_requests from public, anon, authenticated;
revoke update (photo_paths) on public.service_requests from public, anon, authenticated;
grant update (
  status,
  job_price,
  amount_paid,
  payment_status,
  customer_notes,
  customer_id,
  electrician_name,
  updated_at
) on public.service_requests to authenticated;

-- Power-Pilot's customer token photo-read policy queries photo_paths and
-- photo_url on service_requests as the caller role. Anonymous callers only
-- have column-level SELECT privileges, so keep those two path columns readable
-- (rows remain token-scoped by RLS) while preserving the least-privilege
-- column set for the rest of the table.
grant select (photo_paths, photo_url) on public.service_requests to anon;

-- Remove legacy customer-facing direct message inserts. Customer messages are
-- written only by bo-api (service_role), which verifies the request token and
-- applies Edge rate limits. Power-Pilot admin chat keeps its authenticated
-- table grants and admin RLS policy.
drop policy if exists "token_insert_messages" on public.request_messages;
drop policy if exists "customer_token_can_send_request_messages" on public.request_messages;
revoke insert, update, delete on table public.request_messages from public, anon;
revoke insert (request_id, sender, body) on public.request_messages from public, anon;

-- electrician_locations has no customer-facing write policy; anon only reads
-- shared locations through the token policy. Keep authenticated admin grants.
revoke insert, update, delete on table public.electrician_locations from public, anon;

-- Remove direct customer uploads to Supabase Storage. The Edge Function uses
-- service_role, and admin/read policies are intentionally left untouched.
drop policy if exists "Customer can upload photos for own request" on storage.objects;
drop policy if exists "customers_upload_own_photos" on storage.objects;
drop policy if exists "Public can upload service photos" on storage.objects;
revoke insert on table storage.objects from public, anon, authenticated;

-- Close table-level privileges that bypass RLS (TRUNCATE, REFERENCES, TRIGGER,
-- MAINTAIN) and remove every anonymous direct write from the public schema.
-- Anonymous customers only need token-scoped SELECT access to service_requests,
-- request_messages, electrician_locations and storage.objects. All other
-- customer writes go through bo-api (service_role) and admin writes through
-- authenticated administrator policies.
do $$
declare
  v_table record;
begin
  for v_table in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format(
      'revoke truncate, references, trigger, maintain on table public.%I from public, anon, authenticated',
      v_table.tablename
    );
    execute format(
      'revoke insert, update, delete on table public.%I from public, anon',
      v_table.tablename
    );
  end loop;
end $$;

revoke update, delete, truncate, references, trigger on table storage.objects
  from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table storage.buckets
  from public, anon, authenticated;

-- Verify the direct-write surfaces are closed while admin and portal access remain.
do $$
declare
  v_unexpected_policies text;
  v_table record;
begin
  if has_table_privilege('anon', 'public.service_requests', 'INSERT')
     or has_table_privilege('authenticated', 'public.service_requests', 'INSERT')
     or has_table_privilege('anon', 'public.service_requests', 'DELETE')
     or has_table_privilege('authenticated', 'public.service_requests', 'DELETE')
     or has_table_privilege('anon', 'public.service_requests', 'TRUNCATE')
     or has_table_privilege('authenticated', 'public.service_requests', 'TRUNCATE')
     or has_table_privilege('anon', 'public.service_requests', 'REFERENCES')
     or has_table_privilege('authenticated', 'public.service_requests', 'REFERENCES')
     or has_table_privilege('anon', 'public.service_requests', 'TRIGGER')
     or has_table_privilege('authenticated', 'public.service_requests', 'TRIGGER')
     or has_table_privilege('anon', 'public.service_requests', 'MAINTAIN')
     or has_table_privilege('authenticated', 'public.service_requests', 'MAINTAIN')
     or has_column_privilege('anon', 'public.service_requests', 'phone', 'INSERT')
     or has_column_privilege('authenticated', 'public.service_requests', 'phone', 'INSERT')
     or has_column_privilege('anon', 'public.service_requests', 'photo_paths', 'UPDATE')
     or has_column_privilege('authenticated', 'public.service_requests', 'photo_paths', 'UPDATE')
     or has_table_privilege('anon', 'public.request_messages', 'INSERT')
     or has_table_privilege('anon', 'public.request_messages', 'UPDATE')
     or has_table_privilege('anon', 'public.request_messages', 'DELETE')
     or has_table_privilege('anon', 'public.electrician_locations', 'INSERT')
     or has_table_privilege('anon', 'public.electrician_locations', 'UPDATE')
     or has_table_privilege('anon', 'public.electrician_locations', 'DELETE')
     or has_table_privilege('anon', 'storage.objects', 'INSERT')
     or has_table_privilege('authenticated', 'storage.objects', 'INSERT') then
    raise exception 'Direct customer write privileges remain after reconciliation migration.';
  end if;

  -- Detect any unexpected customer-facing write policy, not just the legacy
  -- names dropped above. The only allowed write policies are the documented
  -- Power-Pilot administrator policies.
  select string_agg(
           format('%s.%s (%s)', p.tablename, p.policyname, p.cmd),
           ', ' order by p.tablename, p.policyname
         )
    into v_unexpected_policies
    from pg_policies p
   where p.schemaname = 'public'
     and p.tablename in ('service_requests', 'request_messages', 'electrician_locations')
     and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     and p.roles && array['public', 'anon', 'authenticated']::name[]
     and not (
       (p.tablename = 'service_requests'
        and p.policyname = 'bo_admin_update_service_requests'
        and p.cmd = 'UPDATE')
       or (p.tablename = 'request_messages'
           and p.policyname = 'bo_admin_manage_request_messages'
           and p.cmd = 'ALL')
       or (p.tablename = 'electrician_locations'
           and p.policyname = 'bo_admin_manage_electrician_locations'
           and p.cmd = 'ALL')
     );

  if v_unexpected_policies is not null then
    raise exception 'Unexpected customer-facing write policies remain after reconciliation migration: %', v_unexpected_policies;
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'service_requests'
      and policyname = 'Admin can update service requests'
  ) then
    raise exception 'Legacy admin update policy remains after reconciliation migration.';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname in (
        'Customer can upload photos for own request',
        'customers_upload_own_photos',
        'Public can upload service photos'
      )
  ) then
    raise exception 'Direct customer write policies remain after reconciliation migration.';
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'service_requests'
      and policyname = 'bo_admin_update_service_requests'
      and cmd = 'UPDATE'
      and roles && array['authenticated']::name[]
  ) or not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'request_messages'
      and policyname = 'bo_admin_manage_request_messages'
      and cmd = 'ALL'
      and roles && array['authenticated']::name[]
  ) or not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'electrician_locations'
      and policyname = 'bo_admin_manage_electrician_locations'
      and cmd = 'ALL'
      and roles && array['authenticated']::name[]
  ) then
    raise exception 'Power-Pilot administrator write policies are missing after reconciliation migration.';
  end if;

  if not has_column_privilege('authenticated', 'public.service_requests', 'status', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.service_requests', 'electrician_name', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.service_requests', 'SELECT')
     or not has_table_privilege('authenticated', 'public.request_messages', 'INSERT')
     or not has_table_privilege('authenticated', 'public.request_messages', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.request_messages', 'DELETE')
     or not has_table_privilege('authenticated', 'public.electrician_locations', 'INSERT')
     or not has_table_privilege('authenticated', 'public.electrician_locations', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.electrician_locations', 'DELETE') then
    raise exception 'Power-Pilot admin update access was not preserved.';
  end if;

  if to_regprocedure('public.bo_claim_customer_records()') is null
     or to_regprocedure('public.bo_claim_request(uuid)') is null
     or to_regprocedure('public.bo_customer_portal_data()') is null then
    raise exception 'Customer portal RPC contract is missing after reconciliation migration.';
  end if;

  if not exists (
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
    raise exception 'Customer portal RPCs must be SECURITY DEFINER after reconciliation migration.';
  end if;

  if not has_function_privilege('authenticated', 'public.bo_claim_customer_records()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.bo_claim_request(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.bo_customer_portal_data()', 'EXECUTE')
     or has_function_privilege('anon', 'public.bo_claim_customer_records()', 'EXECUTE')
     or has_function_privilege('anon', 'public.bo_claim_request(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.bo_customer_portal_data()', 'EXECUTE') then
    raise exception 'Customer portal RPC privileges are not restricted to authenticated callers.';
  end if;

  if has_schema_privilege('authenticated', 'private', 'USAGE') then
    raise exception 'Authenticated role unexpectedly retains USAGE on schema private after SECURITY DEFINER portal migration.';
  end if;

  -- No client role may retain RLS-bypassing table privileges, and anon must not
  -- retain any direct write privilege anywhere in the public schema.
  for v_table in
    select tablename from pg_tables where schemaname = 'public'
  loop
    if has_table_privilege('anon', format('public.%I', v_table.tablename), 'INSERT')
       or has_table_privilege('anon', format('public.%I', v_table.tablename), 'UPDATE')
       or has_table_privilege('anon', format('public.%I', v_table.tablename), 'DELETE')
       or has_table_privilege('anon', format('public.%I', v_table.tablename), 'TRUNCATE')
       or has_table_privilege('anon', format('public.%I', v_table.tablename), 'REFERENCES')
       or has_table_privilege('anon', format('public.%I', v_table.tablename), 'TRIGGER')
       or has_table_privilege('anon', format('public.%I', v_table.tablename), 'MAINTAIN') then
      raise exception 'Anonymous role retains unexpected direct privileges on public.%', v_table.tablename;
    end if;

    if has_table_privilege('authenticated', format('public.%I', v_table.tablename), 'TRUNCATE')
       or has_table_privilege('authenticated', format('public.%I', v_table.tablename), 'REFERENCES')
       or has_table_privilege('authenticated', format('public.%I', v_table.tablename), 'TRIGGER')
       or has_table_privilege('authenticated', format('public.%I', v_table.tablename), 'MAINTAIN') then
      raise exception 'Authenticated role retains dangerous table privileges on public.%', v_table.tablename;
    end if;
  end loop;

  if has_table_privilege('anon', 'storage.objects', 'INSERT')
     or has_table_privilege('anon', 'storage.objects', 'UPDATE')
     or has_table_privilege('anon', 'storage.objects', 'DELETE')
     or has_table_privilege('anon', 'storage.objects', 'TRUNCATE')
     or has_table_privilege('anon', 'storage.objects', 'REFERENCES')
     or has_table_privilege('anon', 'storage.objects', 'TRIGGER')
     or has_table_privilege('authenticated', 'storage.objects', 'INSERT')
     or has_table_privilege('authenticated', 'storage.objects', 'UPDATE')
     or has_table_privilege('authenticated', 'storage.objects', 'DELETE')
     or has_table_privilege('authenticated', 'storage.objects', 'TRUNCATE')
     or has_table_privilege('authenticated', 'storage.objects', 'REFERENCES')
     or has_table_privilege('authenticated', 'storage.objects', 'TRIGGER')
     or has_table_privilege('anon', 'storage.buckets', 'INSERT')
     or has_table_privilege('anon', 'storage.buckets', 'UPDATE')
     or has_table_privilege('anon', 'storage.buckets', 'DELETE')
     or has_table_privilege('authenticated', 'storage.buckets', 'INSERT')
     or has_table_privilege('authenticated', 'storage.buckets', 'UPDATE')
     or has_table_privilege('authenticated', 'storage.buckets', 'DELETE') then
    raise exception 'Client roles retain unexpected storage write privileges after reconciliation migration.';
  end if;
end $$;

commit;
