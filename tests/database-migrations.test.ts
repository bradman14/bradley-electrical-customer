import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migrationUrl = (name: string) =>
  new URL(`../supabase/migrations/${name}`, import.meta.url)

const readMigration = (name: string) => readFile(migrationUrl(name), 'utf8')

function normalizeSql(sql: string) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const directBookingPolicies = [
  'Public can submit service requests',
  'customer_accounts_create_own_requests',
  'token_insert_own_request',
]

const directPhotoUpdatePolicies = [
  'customer_token_can_update_own_photos',
  'token_update_own_request',
]

const uploadPolicies = [
  'Customer can upload photos for own request',
  'customers_upload_own_photos',
  'Public can upload service photos',
]

const portalFunctions = [
  'bo_claim_customer_records()',
  'bo_claim_request(uuid)',
  'bo_customer_portal_data()',
]

test('20261218190000 revokes private schema access after requiring SECURITY DEFINER portal RPCs', async () => {
  const normalized = normalizeSql(
    await readMigration('20261218190000_production_edge_api_prerequisites.sql'),
  )

  assert.match(
    normalized,
    /revoke all on schema private from public, anon, authenticated;/,
  )
  assert.doesNotMatch(
    normalized,
    /grant usage on schema private to authenticated/,
  )
  assert.match(
    normalized,
    /power-pilot migration 20261218090000 must be applied before this migration so the customer portal rpcs are security definer/,
  )
  for (const fn of portalFunctions) {
    assert.match(
      normalized,
      new RegExp(`to_regprocedure\\('public\\.${escapeRegExp(fn)}'\\) is null`),
    )
    assert.match(
      normalized,
      new RegExp(`p\\.oid = to_regprocedure\\('public\\.${escapeRegExp(fn)}'\\) and p\\.prosecdef`),
    )
  }
  assert.doesNotMatch(
    normalized,
    /(?:drop|alter|revoke [^;]*on function) (?:public|private)\.bo_(?:claim_customer_records|claim_request|customer_portal_data)/,
  )
})

test('20261218190000 keeps edge proxy tables inaccessible to client roles', async () => {
  const normalized = normalizeSql(
    await readMigration('20261218190000_production_edge_api_prerequisites.sql'),
  )

  for (const table of [
    'private.bo_edge_proxy_nonces',
    'private.bo_edge_rate_limits',
  ]) {
    const escaped = escapeRegExp(table)
    assert.match(normalized, new RegExp(`create table if not exists ${escaped} \\(`))
    assert.match(normalized, new RegExp(`alter table ${escaped} enable row level security;`))
    assert.match(
      normalized,
      new RegExp(`revoke all on table ${escaped} from public, anon, authenticated;`),
    )
    assert.doesNotMatch(
      normalized,
      new RegExp(`grant [^;]* on (?:table )?${escaped}(?: |;|to)`),
    )
  }
})

test('20261218190000 keeps edge proxy RPCs service-role-only and security definer', async () => {
  const normalized = normalizeSql(
    await readMigration('20261218190000_production_edge_api_prerequisites.sql'),
  )

  const functions = [
    {
      name: 'public.bo_consume_edge_proxy_nonce',
      signature: 'public.bo_consume_edge_proxy_nonce(text)',
      returns: 'boolean',
    },
    {
      name: 'public.bo_consume_edge_rate_limits',
      signature: 'public.bo_consume_edge_rate_limits(jsonb)',
      returns: 'jsonb',
    },
    {
      name: 'public.bo_append_customer_photos',
      signature: 'public.bo_append_customer_photos(uuid, text, text[])',
      returns: 'boolean',
    },
  ]

  for (const fn of functions) {
    const escapedSignature = escapeRegExp(fn.signature)
    assert.match(
      normalized,
      new RegExp(
        `create or replace function ${escapeRegExp(fn.name)}\\([^)]*\\) returns ${fn.returns} language plpgsql security definer set search_path = ''`,
      ),
    )
    assert.match(
      normalized,
      new RegExp(`revoke all on function ${escapedSignature} from public, anon, authenticated;`),
    )
    assert.match(
      normalized,
      new RegExp(`grant execute on function ${escapedSignature} to service_role;`),
    )
  }

  assert.doesNotMatch(
    normalized,
    /grant execute on function [^;]*(?:bo_consume_edge_proxy_nonce|bo_consume_edge_rate_limits|bo_append_customer_photos)[^;]*to (?:public|anon|authenticated)/,
  )
})

test('reconciliation migration runs after Power-Pilot hardening migrations and guards prerequisites', async () => {
  const name = '20261220190000_reconcile_direct_write_security.sql'
  const version = name.slice(0, 14)
  assert.ok(version > '20261218090000')
  assert.ok(version > '20261218190000')

  const normalized = normalizeSql(await readMigration(name))
  assert.match(normalized, /column_name = 'customer_id'/)
  assert.match(normalized, /column_name = 'quotation_id'/)
  assert.match(normalized, /to_regprocedure\('public\.bo_force_service_request_ownership\(\)'\) is null/)
  assert.match(normalized, /power-pilot migrations 20261217190000 and 20261218090000 must be applied/)
})

test('reconciliation migration removes direct booking and photo-update policies', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  for (const policy of [...directBookingPolicies, ...directPhotoUpdatePolicies]) {
    const escaped = escapeRegExp(policy.toLowerCase())
    assert.match(
      normalized,
      new RegExp(`drop policy if exists "${escaped}" on public\\.service_requests;`),
    )
  }
})

test('reconciliation migration removes the legacy production admin update policy', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  assert.match(
    normalized,
    /drop policy if exists "admin can update service requests" on public\.service_requests;/,
  )
  assert.match(normalized, /legacy admin update policy remains after reconciliation migration/)
})

test('reconciliation migration removes direct delete policy and revokes delete privileges', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  assert.match(
    normalized,
    /drop policy if exists "token_delete_own_request" on public\.service_requests;/,
  )
  assert.match(
    normalized,
    /revoke delete on table public\.service_requests from public, anon, authenticated;/,
  )
  assert.match(
    normalized,
    /revoke truncate, references, trigger, maintain on table public\.service_requests from public, anon, authenticated;/,
  )
  assert.match(
    normalized,
    /revoke truncate, references, trigger, maintain on table public\.%i from public, anon, authenticated/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', 'public\.service_requests', 'delete'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.service_requests', 'delete'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', 'public\.service_requests', 'truncate'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.service_requests', 'references'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.service_requests', 'trigger'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', 'public\.service_requests', 'maintain'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.service_requests', 'maintain'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', format\('public\.%i', v_table\.tablename\), 'maintain'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', format\('public\.%i', v_table\.tablename\), 'maintain'\)/,
  )
})

test('reconciliation migration closes legacy customer message and location write paths', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  for (const policy of [
    'token_insert_messages',
    'customer_token_can_send_request_messages',
  ]) {
    assert.match(
      normalized,
      new RegExp(`drop policy if exists "${escapeRegExp(policy)}" on public\\.request_messages;`),
    )
  }
  assert.match(
    normalized,
    /revoke insert, update, delete on table public\.request_messages from public, anon;/,
  )
  assert.match(
    normalized,
    /revoke insert \(request_id, sender, body\) on public\.request_messages from public, anon;/,
  )
  assert.match(
    normalized,
    /revoke insert, update, delete on table public\.electrician_locations from public, anon;/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', 'public\.request_messages', 'insert'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', 'public\.request_messages', 'update'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('anon', 'public\.electrician_locations', 'update'\)/,
  )
})

test('reconciliation migration revokes table-level and column-level insert grants', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  assert.match(
    normalized,
    /revoke insert on table public\.service_requests from public, anon, authenticated;/,
  )

  const match = normalized.match(
    /revoke insert \(([^)]*)\) on public\.service_requests from public, anon, authenticated;/,
  )
  assert.ok(match, 'column-level insert revoke is missing')
  const columns = match[1].split(',').map((column) => column.trim())
  for (const column of [
    'customer_name',
    'phone',
    'service',
    'property_type',
    'location',
    'problem',
    'latitude',
    'longitude',
    'reference',
    'access_token',
  ]) {
    assert.ok(columns.includes(column), `missing column-level insert revoke for ${column}`)
  }
})

test('reconciliation migration blocks anon and authenticated photo_paths updates', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  assert.match(
    normalized,
    /revoke update on table public\.service_requests from public, anon, authenticated;/,
  )
  assert.match(
    normalized,
    /revoke update \(photo_paths\) on public\.service_requests from public, anon, authenticated;/,
  )
})

test('reconciliation migration preserves Power-Pilot admin update columns', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  const match = normalized.match(
    /grant update \(([^)]*)\) on public\.service_requests to authenticated;/,
  )
  assert.ok(match, 'authenticated admin update grant is missing')
  const columns = match[1].split(',').map((column) => column.trim())
  for (const column of [
    'status',
    'job_price',
    'amount_paid',
    'payment_status',
    'customer_notes',
    'customer_id',
    'electrician_name',
    'updated_at',
  ]) {
    assert.ok(columns.includes(column), `missing admin update grant for ${column}`)
  }
  assert.equal(columns.includes('photo_paths'), false)

  for (const policy of [
    'bo_admin_read_service_requests',
    'bo_admin_update_service_requests',
    'bo_admin_manage_request_messages',
    'bo_admin_manage_electrician_locations',
    'Admin can view service requests',
    'customer_owner_select_own_requests',
  ]) {
    assert.doesNotMatch(
      normalized,
      new RegExp(`drop policy if exists "${escapeRegExp(policy.toLowerCase())}"`),
    )
  }
  assert.match(
    normalized,
    /drop policy if exists "admin can update service requests" on public\.service_requests;/,
  )
  assert.doesNotMatch(normalized, /(?:drop|revoke [^;]*on) function public\.bo_/)

  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.request_messages', 'insert'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.request_messages', 'update'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.request_messages', 'delete'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.electrician_locations', 'insert'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.electrician_locations', 'update'\)/,
  )
  assert.match(
    normalized,
    /has_table_privilege\('authenticated', 'public\.electrician_locations', 'delete'\)/,
  )
  assert.match(
    normalized,
    /power-pilot administrator write policies are missing after reconciliation migration/,
  )
})

test('reconciliation migration removes direct storage insert permissions and upload policies', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  for (const policy of uploadPolicies) {
    assert.match(
      normalized,
      new RegExp(`drop policy if exists "${escapeRegExp(policy.toLowerCase())}" on storage\\.objects;`),
    )
  }
  assert.match(
    normalized,
    /revoke insert on table storage\.objects from public, anon, authenticated;/,
  )
  assert.doesNotMatch(
    normalized,
    /revoke (?:select|update|delete) on (?:table )?storage\.objects/,
  )
  for (const policy of [
    'bo_admin_read_request_photos',
    'Customer token read request photos',
    'bo_admin_read_service_photos',
    'Admin can view service photos',
  ]) {
    assert.doesNotMatch(
      normalized,
      new RegExp(`drop policy if exists "${escapeRegExp(policy.toLowerCase())}"`),
    )
  }
})

test('ownership migration runs after the required hardening migrations and guards prerequisites', async () => {
  const name = '20261220200000_preserve_service_role_booking_ownership.sql'
  const version = name.slice(0, 14)
  assert.ok(version > '20261218090000')
  assert.ok(version > '20261220190000')

  const normalized = normalizeSql(await readMigration(name))
  assert.match(
    normalized,
    /to_regprocedure\('public\.bo_force_service_request_ownership\(\)'\) is null/,
  )
  assert.match(
    normalized,
    /tgname = 'bo_force_service_request_ownership' and tgrelid = 'public\.service_requests'::regclass and not tgisinternal and tgenabled <> 'd' and \(tgtype & 7\) = 7/,
  )
  assert.match(
    normalized,
    /power-pilot migration 20261218090000 must be applied before this migration/,
  )
})

test('ownership migration preserves trusted service-role ownership and keeps client ownership enforced', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220200000_preserve_service_role_booking_ownership.sql'),
  )

  assert.match(
    normalized,
    /create or replace function public\.bo_force_service_request_ownership\(\) returns trigger language plpgsql security definer set search_path = ''/,
  )
  assert.match(
    normalized,
    /if coalesce\(auth\.role\(\), ''\) = 'service_role' then/,
  )
  assert.match(
    normalized,
    /from auth\.users u where u\.id = new\.customer_user_id and u\.email_confirmed_at is not null and nullif\(trim\(u\.email\), ''\) is not null/,
  )
  assert.match(normalized, /new\.customer_email := v_email;/)
  assert.match(
    normalized,
    /if not found then new\.customer_user_id := null; new\.customer_email := null;/,
  )
  assert.match(
    normalized,
    /if v_uid is null then new\.customer_user_id := null; new\.customer_email := null;/,
  )
  assert.match(
    normalized,
    /from auth\.users u where u\.id = v_uid and u\.email_confirmed_at is not null and nullif\(trim\(u\.email\), ''\) is not null/,
  )
  assert.match(
    normalized,
    /if v_email is null then new\.customer_user_id := null; new\.customer_email := null;/,
  )
  assert.match(
    normalized,
    /tgenabled <> 'd' and \(tgtype & 7\) = 7/,
  )
  assert.match(
    normalized,
    /revoke all on function public\.bo_force_service_request_ownership\(\) from public, anon, authenticated;/,
  )
  assert.doesNotMatch(
    normalized,
    /grant (?:all|execute)[^;]*on function public\.bo_force_service_request_ownership\(\)[^;]*to (?:public|anon|authenticated)/,
  )
  assert.match(normalized, /booking ownership trigger is missing after migration/)
})

test('reconciliation migration postflight verifies security and preserves portal RPCs', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220190000_reconcile_direct_write_security.sql'),
  )

  assert.match(normalized, /has_table_privilege\('anon', 'public\.service_requests', 'insert'\)/)
  assert.match(normalized, /has_table_privilege\('authenticated', 'public\.service_requests', 'insert'\)/)
  assert.match(normalized, /has_table_privilege\('anon', 'public\.service_requests', 'delete'\)/)
  assert.match(normalized, /has_table_privilege\('authenticated', 'public\.service_requests', 'delete'\)/)
  assert.match(normalized, /has_column_privilege\('anon', 'public\.service_requests', 'photo_paths', 'update'\)/)
  assert.match(normalized, /has_column_privilege\('authenticated', 'public\.service_requests', 'photo_paths', 'update'\)/)
  assert.match(normalized, /has_table_privilege\('anon', 'public\.service_requests', 'maintain'\)/)
  assert.match(normalized, /has_table_privilege\('authenticated', 'public\.service_requests', 'maintain'\)/)
  assert.match(normalized, /has_table_privilege\('anon', format\('public\.%i', v_table\.tablename\), 'maintain'\)/)
  assert.match(normalized, /has_table_privilege\('authenticated', format\('public\.%i', v_table\.tablename\), 'maintain'\)/)
  assert.match(normalized, /has_table_privilege\('anon', 'storage\.objects', 'insert'\)/)
  assert.match(normalized, /has_table_privilege\('authenticated', 'storage\.objects', 'insert'\)/)
  assert.match(normalized, /power-pilot admin update access was not preserved/)
  assert.match(normalized, /customer portal rpc contract is missing after reconciliation migration/)

  for (const fn of portalFunctions) {
    assert.match(
      normalized,
      new RegExp(`to_regprocedure\\('public\\.${escapeRegExp(fn)}'\\) is null`),
    )
    assert.match(
      normalized,
      new RegExp(`p\\.oid = to_regprocedure\\('public\\.${escapeRegExp(fn)}'\\) and p\\.prosecdef`),
    )
    assert.match(
      normalized,
      new RegExp(`has_function_privilege\\('authenticated', 'public\\.${escapeRegExp(fn)}', 'execute'\\)`),
    )
    assert.match(
      normalized,
      new RegExp(`has_function_privilege\\('anon', 'public\\.${escapeRegExp(fn)}', 'execute'\\)`),
    )
  }

  assert.match(normalized, /from pg_policies p/)
  assert.match(normalized, /p\.tablename in \('service_requests', 'request_messages', 'electrician_locations'\)/)
  assert.match(normalized, /p\.cmd in \('insert', 'update', 'delete', 'all'\)/)
  assert.match(normalized, /p\.roles && array\['public', 'anon', 'authenticated'\]::name\[\]/)
  assert.match(normalized, /p\.policyname = 'bo_admin_update_service_requests'/)
  assert.match(normalized, /p\.policyname = 'bo_admin_manage_request_messages'/)
  assert.match(normalized, /p\.policyname = 'bo_admin_manage_electrician_locations'/)
  assert.match(normalized, /unexpected customer-facing write policies remain after reconciliation migration/)
  assert.match(normalized, /legacy admin update policy remains after reconciliation migration/)
  assert.match(normalized, /customer portal rpcs must be security definer after reconciliation migration/)
  assert.match(normalized, /customer portal rpc privileges are not restricted to authenticated callers/)
  assert.match(normalized, /has_schema_privilege\('authenticated', 'private', 'usage'\)/)
})

test('claim migration runs after ownership hardening and guards prerequisites', async () => {
  const name = '20261220300000_harden_customer_request_claim.sql'
  const version = name.slice(0, 14)
  assert.ok(version > '20261220200000')
  assert.ok(version > '20261220190000')

  const normalized = normalizeSql(await readMigration(name))
  assert.match(normalized, /to_regprocedure\('public\.bo_claim_request\(uuid\)'\) is null/)
  assert.match(normalized, /column_name = 'customer_id'/)
  assert.match(normalized, /column_name = 'auth_user_id'/)
  assert.match(
    normalized,
    /power-pilot migrations 20261217190000 and 20261218090000 must be applied before this migration/,
  )
})

test('claim RPC rejects already-owned requests and serializes concurrent claims', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220300000_harden_customer_request_claim.sql'),
  )

  assert.match(
    normalized,
    /create or replace function public\.bo_edge_claim_customer_request\([^)]*\) returns boolean language plpgsql security definer set search_path = ''/,
  )
  assert.match(
    normalized,
    /from public\.service_requests where id = p_request_id for update;/,
  )
  assert.match(
    normalized,
    /if v_request\.customer_user_id is not null and v_request\.customer_user_id <> p_user_id then raise exception 'this request is already linked to another account\.' using errcode = 'pt409';/,
  )

  const lockPosition = normalized.indexOf('for update')
  const ownerCheckPosition = normalized.indexOf('v_request.customer_user_id is not null')
  assert.ok(lockPosition >= 0, 'claim RPC must lock the request row')
  assert.ok(ownerCheckPosition > lockPosition, 'owner check must run after the row lock')

  assert.match(
    normalized,
    /revoke all on function public\.bo_edge_claim_customer_request\(uuid, text, uuid\) from public, anon, authenticated;/,
  )
  assert.match(
    normalized,
    /grant execute on function public\.bo_edge_claim_customer_request\(uuid, text, uuid\) to service_role;/,
  )
  assert.match(normalized, /edge customer claim rpc is missing or not security definer after migration/)
  assert.match(normalized, /edge customer claim rpc must not be executable by client roles/)
  assert.match(normalized, /edge customer claim rpc must be executable by service_role/)
})

test('claim RPC requires a confirmed email and derives it from auth.users', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220300000_harden_customer_request_claim.sql'),
  )

  assert.match(
    normalized,
    /from auth\.users u where u\.id = p_user_id and u\.email_confirmed_at is not null and nullif\(trim\(u\.email\), ''\) is not null/,
  )
  assert.match(
    normalized,
    /if v_email is null then raise exception 'a verified email address is required to claim this request\.' using errcode = 'pt403';/,
  )
  assert.match(
    normalized,
    /set customer_user_id = p_user_id, customer_email = v_email, customer_id = case when v_request\.customer_id is not null and exists \( select 1 from public\.customers c where c\.id = v_request\.customer_id and c\.auth_user_id = p_user_id \) then v_request\.customer_id else v_customer_id end/,
  )
  assert.doesNotMatch(normalized, /p_email|p_customer_email/)
})

test('claim RPC links matching customer records and preserves existing ownership', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220300000_harden_customer_request_claim.sql'),
  )

  assert.match(
    normalized,
    /update public\.customers c set auth_user_id = p_user_id, updated_at = now\(\) where c\.auth_user_id is null and c\.email is not null and lower\(trim\(c\.email\)\) = v_email;/,
  )
  assert.match(
    normalized,
    /select c\.id into v_customer_id from public\.customers c where c\.auth_user_id = p_user_id order by c\.created_at asc, c\.id asc limit 1;/,
  )
  assert.match(
    normalized,
    /customer_id = case when v_request\.customer_id is not null and exists \( select 1 from public\.customers c where c\.id = v_request\.customer_id and c\.auth_user_id = p_user_id \) then v_request\.customer_id else v_customer_id end/,
  )
})

test('claim migration tightens the authenticated claim RPC against cross-account customer links', async () => {
  const normalized = normalizeSql(
    await readMigration('20261220300000_harden_customer_request_claim.sql'),
  )

  assert.match(
    normalized,
    /create or replace function public\.bo_claim_request\(p_request_id uuid\) returns boolean language plpgsql security definer set search_path = ''/,
  )
  assert.match(
    normalized,
    /where c\.id = v_request\.customer_id and c\.auth_user_id is not null and c\.auth_user_id <> v_uid/,
  )
  assert.match(
    normalized,
    /revoke all on function public\.bo_claim_request\(uuid\) from public, anon;/,
  )
  assert.match(
    normalized,
    /grant execute on function public\.bo_claim_request\(uuid\) to authenticated;/,
  )
  assert.match(
    normalized,
    /authenticated request claim rpc must remain security definer and authenticated-only/,
  )
})
