#!/usr/bin/env node
/**
 * Reproducible local PostgreSQL harness for B.O Electrical Solutions.
 *
 * It connects ONLY to the isolated local PostgreSQL cluster configured through
 * the BO_LOCAL_PG_* environment variables (defaults target the temporary
 * cluster on 127.0.0.1:55432). It never talks to Supabase or any remote host.
 *
 * What it does:
 *   1. Creates (if needed) a dedicated harness database (default:
 *      bo_local_harness) inside the isolated cluster.
 *   2. Resets the harness database schemas and installs minimal Supabase
 *      compatible auth/storage stubs plus default privileges matching hosted
 *      Supabase grants, so migration REVOKE/GRANT assertions are meaningful.
 *   3. Applies Power-Pilot and Customer-App migrations in the required order.
 *      With --stage <1|2|3> it applies the production staged bridge order up to
 *      that stage and runs the matching stage SQL suite instead of the final
 *      postflight suite.
 *   4. Optionally runs the real-database test SQL and concurrency checks.
 *
 * Usage:
 *   node scripts/local-db-harness.mjs [--apply-only] [--no-tests]
 *   node scripts/local-db-harness.mjs --stage 1|2|3 [--apply-only] [--no-tests]
 *
 * Environment:
 *   BO_LOCAL_PG_HOST      default 127.0.0.1
 *   BO_LOCAL_PG_PORT      default 55432
 *   BO_LOCAL_PG_USER      default postgres
 *   BO_LOCAL_PG_DATABASE  default bo_local_harness
 *   BO_LOCAL_PSQL         optional full path to psql
 *   BO_POWER_PILOT_DIR    default ../bo-power-pilot (sibling of this repo)
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const powerPilotDir = path.resolve(
  process.env.BO_POWER_PILOT_DIR ?? path.join(repoRoot, '..', 'bo-power-pilot'),
)

const pgHost = process.env.BO_LOCAL_PG_HOST ?? '127.0.0.1'
const pgPort = process.env.BO_LOCAL_PG_PORT ?? '55432'
const pgUser = process.env.BO_LOCAL_PG_USER ?? 'postgres'
const harnessDb = process.env.BO_LOCAL_PG_DATABASE ?? 'bo_local_harness'

function findPsql() {
  if (process.env.BO_LOCAL_PSQL) return process.env.BO_LOCAL_PSQL
  const candidates = [
    'psql',
    'C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe',
    'C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe',
    'C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe',
  ]
  for (const candidate of candidates) {
    if (candidate === 'psql') {
      const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' })
      if (probe.status === 0) return candidate
      continue
    }
    if (existsSync(candidate)) return candidate
  }
  throw new Error(
    'psql was not found. Set BO_LOCAL_PSQL to the PostgreSQL psql executable.',
  )
}

const psqlBin = findPsql()

function psqlArgs(database, extra = []) {
  return [
    '-X',
    '-q',
    '-v',
    'ON_ERROR_STOP=1',
    '-h',
    pgHost,
    '-p',
    pgPort,
    '-U',
    pgUser,
    '-d',
    database,
    ...extra,
  ]
}

function runPsql(database, args, input) {
  const result = spawnSync(psqlBin, psqlArgs(database, args), {
    input,
    encoding: 'utf8',
    env: { ...process.env, PGCLIENTENCODING: 'UTF8' },
  })
  if (result.error) throw result.error
  return result
}

function mustRunPsql(database, args, input, label) {
  const result = runPsql(database, args, input)
  if (result.status !== 0) {
    const details = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
    throw new Error(`${label} failed (exit ${result.status}):\n${details}`)
  }
  return result.stdout
}

const bootstrapSql = `
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit nobypassrls;
  else
    alter role anon nologin noinherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit nobypassrls;
  else
    alter role authenticated nologin noinherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  else
    alter role service_role nologin noinherit bypassrls;
  end if;
end $$;

create schema public;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
-- Hosted Supabase grants USAGE on the auth schema so RLS policies and
-- SECURITY INVOKER functions can call auth.uid()/auth.role(), while the
-- auth.users table itself remains inaccessible to client roles.
grant usage on schema auth to anon, authenticated, service_role;
revoke all on table auth.users from public, anon, authenticated;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select (
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
$$;

grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_accessed_at timestamptz,
  metadata jsonb
);
alter table storage.objects enable row level security;

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select case
    when array_length(string_to_array(name, '/'), 1) > 1 then
      (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
    else '{}'::text[]
  end;
$$;

grant usage on schema storage to anon, authenticated, service_role;
grant all on table storage.buckets to anon, authenticated, service_role;
grant all on table storage.objects to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
`

/**
 * Shared production project history is split across two repositories.
 *
 * The early Customer-App schema/bootstrap migrations must run after Power-Pilot
 * core schema (which supplies canonical columns such as phone/problem) but
 * before Power-Pilot admin tables, which Customer-App customer sync references.
 *
 * The three production rollout stages are:
 *   1. Bridge: Power-Pilot contract hardening + portal/bookings, Customer-App
 *      Edge prerequisites, service-role ownership preservation, and hardened
 *      Edge claim RPC, while direct legacy writes remain open.
 *   2. Cutover: Customer-App direct-write reconciliation closes legacy direct
 *      client writes after updated Edge + Worker are live.
 *   3. Documents: Power-Pilot invoice/quotation integrity, lifecycle, and
 *      pricing/history migrations.
 *
 * The canonical full fresh-database rehearsal uses the same stage order, with
 * the local-only 0813/0814 Turnstile migrations inserted before the bridge
 * stages (their effects are superseded by 1819/2019). Stage mode deliberately
 * skips 0813/0814 because production never applied them and those migrations
 * drop legacy direct-write policies that production still has until the stage-2
 * cutover; keeping them would not reproduce the production bridge state.
 */
const coreMigrations = [
  { repo: 'power-pilot', file: '20261204173520_create_bo_core_schema.sql' },
  { repo: 'customer', file: '20261205082125_create_customer_app_schema.sql' },
  { repo: 'customer', file: '20261205082804_reference_default_and_storage_policy.sql' },
  { repo: 'customer', file: '20261205082815_narrow_remaining_grants.sql' },
  { repo: 'customer', file: '20261205085141_connect_customer_app_to_power_pilot.sql' },
  { repo: 'power-pilot', file: '20261205120000_add_power_pilot_admin_tables.sql' },
  { repo: 'customer', file: '20261205085535_sync_customers_from_service_requests.sql' },
  { repo: 'customer', file: '20261205090048_harden_service_request_trigger.sql' },
  { repo: 'customer', file: '20261205090509_default_customer_request_credentials.sql' },
  { repo: 'power-pilot', file: '20261205130000_atomic_inventory_movements.sql' },
  { repo: 'power-pilot', file: '20261205140000_atomic_service_request_payments.sql' },
  { repo: 'power-pilot', file: '20261205150000_atomic_document_save.sql' },
  { repo: 'power-pilot', file: '20261205160000_atomic_inventory_item_creation.sql' },
  { repo: 'power-pilot', file: '20261205170000_atomic_job_creation.sql' },
  { repo: 'power-pilot', file: '20261205210000_add_missing_foreign_key_indexes.sql' },
  { repo: 'power-pilot', file: '20261205211000_optimize_rls_policy_initplans.sql' },
  { repo: 'power-pilot', file: '20261207213428_atomic_quote_conversion.sql' },
]

const localTurnstileMigrations = [
  { repo: 'customer', file: '20261208130000_atomic_photo_path_append.sql' },
  { repo: 'customer', file: '20261208140000_require_turnstile_for_public_requests.sql' },
]

const stageMigrations = {
  1: [
    { repo: 'power-pilot', file: '20261217190000_admin_request_contract_hardening.sql' },
    { repo: 'power-pilot', file: '20261218090000_customer_portal_and_booking_integrity.sql' },
    { repo: 'power-pilot', file: '20261218185659_reconcile_staging_schema_payment.sql' },
    { repo: 'customer', file: '20261218190000_production_edge_api_prerequisites.sql' },
    { repo: 'customer', file: '20261220200000_preserve_service_role_booking_ownership.sql' },
    { repo: 'customer', file: '20261220300000_harden_customer_request_claim.sql' },
  ],
  2: [
    { repo: 'customer', file: '20261220190000_reconcile_direct_write_security.sql' },
  ],
  3: [
    { repo: 'power-pilot', file: '20261221120000_invoice_quotation_integrity.sql' },
    { repo: 'power-pilot', file: '20261221130000_quotation_downstream_lifecycle.sql' },
    { repo: 'power-pilot', file: '20261221140000_document_pricing_history.sql' },
    { repo: 'power-pilot', file: '20261221150000_payment_operation_idempotency.sql' },
    { repo: 'customer', file: '20261222110000_reconcile_staging_booking_security.sql' },
    { repo: 'power-pilot', file: '20261222120000_reconcile_document_lifecycle.sql' },
    { repo: 'power-pilot', file: '20261222130000_sync_technician_job_availability.sql' },
    { repo: 'power-pilot', file: '20261222140000_reconcile_invoice_payment_state.sql' },
    { repo: 'power-pilot', file: '20261222150000_job_status_history.sql' },
    { repo: 'power-pilot', file: '20261222160000_link_quotations_to_existing_jobs.sql' },
  ],
}

const migrations = [
  ...coreMigrations,
  ...localTurnstileMigrations,
  ...stageMigrations[1],
  ...stageMigrations[2],
  ...stageMigrations[3],
]

function stageMigrationsThrough(stage) {
  return [
    ...coreMigrations,
    ...stageMigrations[1],
    ...(stage >= 2 ? stageMigrations[2] : []),
    ...(stage >= 3 ? stageMigrations[3] : []),
  ]
}

function migrationPath(entry) {
  if (entry.repo === 'power-pilot') {
    return path.join(powerPilotDir, 'supabase', 'migrations', entry.file)
  }
  return path.join(repoRoot, 'supabase', 'migrations', entry.file)
}

function ensureDatabase() {
  const check = runPsql(
    'postgres',
    ['-Atc', `select 1 from pg_database where datname = '${harnessDb}'`],
  )
  if (check.status !== 0) {
    throw new Error(`Could not connect to isolated PostgreSQL cluster:\n${check.stderr}`)
  }
  if (check.stdout.trim() !== '1') {
    mustRunPsql(
      'postgres',
      ['-c', `create database "${harnessDb}"`],
      undefined,
      `create database ${harnessDb}`,
    )
  }
}

function resetHarnessDatabase() {
  mustRunPsql(
    harnessDb,
    [
      '-c',
      'drop schema if exists private cascade; drop schema if exists storage cascade; drop schema if exists auth cascade; drop schema if exists public cascade;',
    ],
    undefined,
    'reset harness schemas',
  )
  mustRunPsql(harnessDb, [], bootstrapSql, 'install Supabase stubs')
}

function applyMigrations(list) {
  for (const entry of list) {
    const filePath = migrationPath(entry)
    if (!existsSync(filePath)) {
      throw new Error(`Migration file not found: ${filePath}`)
    }
    if (entry.file === '20261222110000_reconcile_staging_booking_security.sql') {
      const fixture = `
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d9000000-0000-4000-8000-000000000010','stage2-admin@example.test',now()),
 ('d9000000-0000-4000-8000-000000000011','stage2-customer@example.test',now())
on conflict (id) do nothing;
insert into public.customers(id,full_name,phone,email,location,auth_user_id)
values ('d9000000-0000-4000-8000-000000000002','Staging Gap Fixture','254770000901','stage2-customer@example.test','Nairobi','d9000000-0000-4000-8000-000000000011')
on conflict (id) do nothing;
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
insert into public.service_requests(id,customer_id,customer_user_id,customer_email,customer_name,phone,service,property_type,location,status,access_token,job_price)
values ('d9000000-0000-4000-8000-000000000001','d9000000-0000-4000-8000-000000000002','d9000000-0000-4000-8000-000000000011','stage2-customer@example.test','Staging Gap Fixture','254770000901','Electrical Repairs','House','Nairobi','received',repeat('d9',32),500)
on conflict (id) do nothing;
insert into public.quotations(id,quote_number,customer_id,status,subtotal,total)
values ('d9000000-0000-4000-8000-000000000003','STAGE2-Q-1','d9000000-0000-4000-8000-000000000002','approved',500,500)
on conflict (id) do nothing;
insert into public.jobs(id,job_number,customer_id,service_request_id,quotation_id,service_category,job_price,status)
values ('d9000000-0000-4000-8000-000000000004','STAGE2-J-1','d9000000-0000-4000-8000-000000000002','d9000000-0000-4000-8000-000000000001','d9000000-0000-4000-8000-000000000003','Electrical Repairs',500,'quoted')
on conflict (id) do nothing;
insert into public.invoices(id,invoice_number,customer_id,job_id,quotation_id,status,subtotal,total)
values ('d9000000-0000-4000-8000-000000000005','STAGE2-I-1','d9000000-0000-4000-8000-000000000002','d9000000-0000-4000-8000-000000000004','d9000000-0000-4000-8000-000000000003','unpaid',500,500)
on conflict (id) do nothing;
insert into public.document_items(id,document_type,quotation_id,item_type,description,quantity,unit_price,line_total,original_unit_price,discount_rate,discount_amount)
values ('d9000000-0000-4000-8000-000000000006','quotation','d9000000-0000-4000-8000-000000000003','material','Existing line',1,500,500,550,9.09,50)
on conflict (id) do nothing;
reset role;
do $$ begin
  if (select count(*) from pg_trigger where tgrelid='public.payment_history'::regclass
      and tgname in ('bo_payment_history_enforce_operation_ledger','bo_payment_history_mark_operation_recorded','bo_payment_operation_immutable')
      and not tgisinternal and tgenabled <> 'D') <> 3 then
    raise exception 'Gap fixture requires all three existing payment protections.';
  end if;
end $$;
alter table public.service_requests drop column customer_id cascade;
alter table public.customers drop column auth_user_id cascade;
alter table public.jobs drop column quotation_id cascade;
alter table public.document_items drop column original_unit_price cascade, drop column discount_rate cascade, drop column discount_amount cascade;
alter table public.quotations drop column revision_history cascade;
alter table public.invoices drop column revision_history cascade;
commit;`
      mustRunPsql(harnessDb, [], fixture, 'prepare staging-gap PostgreSQL fixture')
      console.log('  staged actual missing-column shape with payment ledger protections intact')
      mustRunPsql(
        harnessDb,
        ['-f', migrationPath({ repo: 'power-pilot', file: '20261218185659_reconcile_staging_schema_payment.sql' })],
        undefined,
        'reconcile staging-gap schema and payment compatibility',
      )
      console.log('  reconciled missing columns against pre-existing ledger and trigger state')
      const payment = `
begin;
set local request.jwt.claims = '{"role":"service_role"}';
set local role service_role;
select public.bo_record_service_request_payment(
 'd9000000-0000-4000-8000-000000000020'::uuid,
 'd9000000-0000-4000-8000-000000000001'::uuid,
 125, current_date, 'cash', 'STAGE2-REHEARSAL', 'existing payment fixture');
commit;`
      mustRunPsql(harnessDb, [], payment, 'create existing ledger-backed payment fixture')
    }
    const started = Date.now()
    mustRunPsql(
      harnessDb,
      ['-f', filePath],
      undefined,
      `migration ${entry.repo}/${entry.file}`,
    )
    console.log(`  applied ${entry.repo}/${entry.file} (${Date.now() - started}ms)`)

    if (entry.file === '20261222120000_reconcile_document_lifecycle.sql') {
      mustRunPsql(
        harnessDb,
        [],
        `begin;
          set local request.headers='{"bo_access_token":"${'d9'.repeat(32)}"}';
          set local request.jwt.claims='{"sub":"d9000000-0000-4000-8000-000000000011","role":"authenticated"}';
          set local role authenticated;
          select public.bo_claim_request('d9000000-0000-4000-8000-000000000001');
          reset role;
          update public.customers set auth_user_id='d9000000-0000-4000-8000-000000000011' where id='d9000000-0000-4000-8000-000000000002';
          update public.service_requests set customer_id='d9000000-0000-4000-8000-000000000002' where id='d9000000-0000-4000-8000-000000000001';
          update public.jobs set quotation_id='d9000000-0000-4000-8000-000000000003' where id='d9000000-0000-4000-8000-000000000004';
          update public.document_items set original_unit_price=550,discount_rate=9.09,discount_amount=50 where id='d9000000-0000-4000-8000-000000000006';
          update public.quotations set revision_history='[{"rehearsal":"preserve"}]'::jsonb where id='d9000000-0000-4000-8000-000000000003';
          update public.invoices set revision_history='[{"rehearsal":"preserve"}]'::jsonb where id='d9000000-0000-4000-8000-000000000005';
        commit;`,
        'populate repaired ownership and document fields for idempotency fixture',
      )
      mustRunPsql(
        harnessDb,
        [],
        `do $$ begin
          if not exists (select 1 from public.service_requests where id='d9000000-0000-4000-8000-000000000001') then
            raise exception 'Staging-gap reconciliation did not preserve the pre-existing booking row.';
          end if;
          if (select count(*) from pg_trigger where tgrelid='public.payment_history'::regclass
              and tgname in ('bo_payment_history_enforce_operation_ledger','bo_payment_history_mark_operation_recorded','bo_payment_operation_immutable')
              and not tgisinternal and tgenabled <> 'D') <> 3 then
            raise exception 'Staging-gap reconciliation changed payment validation triggers.';
          end if;
          if not exists (select 1 from public.customers where id='d9000000-0000-4000-8000-000000000002' and auth_user_id='d9000000-0000-4000-8000-000000000011')
             or not exists (select 1 from public.service_requests where id='d9000000-0000-4000-8000-000000000001' and customer_id='d9000000-0000-4000-8000-000000000002')
             or not exists (select 1 from public.jobs where id='d9000000-0000-4000-8000-000000000004' and quotation_id='d9000000-0000-4000-8000-000000000003')
             or not exists (select 1 from public.quotations where id='d9000000-0000-4000-8000-000000000003')
             or not exists (select 1 from public.invoices where id='d9000000-0000-4000-8000-000000000005')
             or not exists (select 1 from public.document_items where id='d9000000-0000-4000-8000-000000000006' and unit_price=500 and original_unit_price=550 and discount_rate=9.09 and discount_amount=50)
             or not exists (select 1 from public.quotations where id='d9000000-0000-4000-8000-000000000003' and revision_history='[{"rehearsal":"preserve"}]'::jsonb)
             or not exists (select 1 from public.invoices where id='d9000000-0000-4000-8000-000000000005' and revision_history='[{"rehearsal":"preserve"}]'::jsonb)
             or not exists (select 1 from public.payment_history p join public.bo_payment_operation_ledger l on l.operation_id=p.operation_id and l.state='recorded' where p.service_request_id='d9000000-0000-4000-8000-000000000001') then
            raise exception 'Staging-gap reconciliation failed to preserve ownership, document, or payment fixture data.';
          end if;
        end $$;`,
        'staging-gap data and payment-protection verification',
      )
      console.log('  pre-existing booking preserved; payment ledger and all three triggers intact')
    }

    if (entry.file === '20261221150000_payment_operation_idempotency.sql') {
      mustRunPsql(
        harnessDb,
        ['-f', filePath],
        undefined,
        'idempotent payment compatibility migration reapply',
      )
      const compatibilityTest = path.join(
        powerPilotDir,
        'tests',
        'payment-legacy-compatibility.sql',
      )
      if (!existsSync(compatibilityTest)) {
        throw new Error(`Power-Pilot legacy compatibility SQL test not found: ${compatibilityTest}`)
      }
      mustRunPsql(
        harnessDb,
        ['-f', compatibilityTest],
        undefined,
        'legacy payment RPC bridge test',
      )
      console.log('  bridge reapply and legacy payment RPC compatibility test passed')
    }

  }
}

async function runSqlTestFile(filePath) {
  const sql = await readFile(filePath, 'utf8')
  const result = runPsql(harnessDb, [], sql)
  if (result.status !== 0) {
    const details = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
    throw new Error(`SQL test ${path.basename(filePath)} failed:\n${details}`)
  }
  if (result.stdout.trim()) process.stdout.write(result.stdout)
}

function spawnPsql(database, sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(psqlBin, [...psqlArgs(database), '-At'], {
      env: { ...process.env, PGCLIENTENCODING: 'UTF8' },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, stdout, stderr }))
    child.stdin.end(sql)
  })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Real concurrency checks using separate PostgreSQL connections. Each race
 * holds a transaction open with pg_sleep so the competing session is forced
 * to wait on the row lock taken by the database function under test.
 */
async function runConcurrencyTests() {
  const ids = {
    request: 'c7000000-0000-4000-8000-000000000001',
    token: 'c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7',
    paymentRequest: 'c7000000-0000-4000-8000-000000000002',
    duplicatePaymentRequest: 'c7000000-0000-4000-8000-000000000004',
    photoRequest: 'c7000000-0000-4000-8000-000000000003',
    photoToken: 'd7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7d7',
    userA: '11111111-1111-4111-8111-111111111111',
    userB: '22222222-2222-4222-8222-222222222222',
    admin: 'add2067b-4a86-4ec6-a47f-57dda2bfe194',
  }
  const claimSql = (userId) => `set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select public.bo_edge_claim_customer_request('${ids.request}'::uuid, '${ids.token}', '${userId}'::uuid);`
  const paymentSql = (operationId, requestId, amount, reference) => `set local role authenticated;
set local request.jwt.claims = '{"sub":"${ids.admin}","role":"authenticated"}';
select id from public.bo_record_service_request_payment(
  '${operationId}'::uuid, '${requestId}'::uuid,
  ${amount}, '2026-03-01', 'mpesa', '${reference}', null
);`
  const photoSql = (path) => `set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select public.bo_append_customer_photos(
  '${ids.photoRequest}'::uuid, '${ids.photoToken}', array['${ids.photoRequest}/${path}']
);`

  mustRunPsql(
    harnessDb,
    [],
    `begin;
insert into auth.users (id, email, email_confirmed_at) values
  ('${ids.admin}', 'admin@boelectrical.test', now()),
  ('${ids.userA}', 'race.a@example.com', now()),
  ('${ids.userB}', 'race.b@example.com', now())
on conflict (id) do nothing;
insert into public.service_requests (
  id, customer_name, phone, service, property_type, location,
  access_token, status, job_price, amount_paid, photo_paths
) values
  ('${ids.request}', 'Claim Race', '254770000001', 'Electrical Repairs', 'House', 'Nairobi',
   '${ids.token}', 'received', null, 0, null),
  ('${ids.paymentRequest}', 'Payment Race', '254770000002', 'Electrical Repairs', 'House', 'Nairobi',
   'e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7', 'assigned', 1000, 0, null),
  ('${ids.duplicatePaymentRequest}', 'Payment Retry Race', '254770000004', 'Electrical Repairs', 'House', 'Nairobi',
   'e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8e8', 'assigned', 1000, 0, null),
  ('${ids.photoRequest}', 'Photo Race', '254770000003', 'Electrical Repairs', 'House', 'Nairobi',
   '${ids.photoToken}', 'received', null, 0,
   array[
     '${ids.photoRequest}/00000000-0000-4000-8000-000000000001.jpg',
     '${ids.photoRequest}/00000000-0000-4000-8000-000000000002.jpg',
     '${ids.photoRequest}/00000000-0000-4000-8000-000000000003.jpg',
     '${ids.photoRequest}/00000000-0000-4000-8000-000000000004.jpg'
   ]);
commit;`,
    'concurrency fixtures',
  )

  // 1. Simultaneous claims: second session must wait and then be rejected.
  {
    const first = spawnPsql(
      harnessDb,
      `begin;\n${claimSql(ids.userA)}\nselect pg_sleep(1.5);\ncommit;`,
    )
    await sleep(300)
    const secondStart = Date.now()
    const second = spawnPsql(harnessDb, `begin;\n${claimSql(ids.userB)}\ncommit;`)
    const [firstResult, secondResult] = await Promise.all([first, second])
    const secondElapsed = Date.now() - secondStart
    if (firstResult.status !== 0) {
      throw new Error(`claim race winner failed:\n${firstResult.stderr}`)
    }
    if (secondResult.status === 0 || !/already linked to another account/i.test(secondResult.stderr)) {
      throw new Error(
        `claim race loser must be rejected with PT409 after waiting:\n${secondResult.stderr}`,
      )
    }
    if (secondElapsed < 700) {
      throw new Error(
        `claim race loser did not wait for the winner transaction (${secondElapsed}ms)`,
      )
    }
    const owner = mustRunPsql(
      harnessDb,
      ['-Atc', `select customer_user_id from public.service_requests where id = '${ids.request}'`],
      undefined,
      'claim race owner check',
    ).trim()
    if (owner !== ids.userA) {
      throw new Error(`claim race produced unexpected owner ${owner}`)
    }
    console.log('  concurrency: atomic claim serialized (second claim rejected)')
  }

  // 2. Simultaneous payments must not overpay.
  {
    const first = spawnPsql(
      harnessDb,
      `begin;\n${paymentSql('e7000000-0000-4000-8000-000000000001', ids.paymentRequest, 600, 'RACE-1')}\nselect pg_sleep(1.5);\ncommit;`,
    )
    await sleep(300)
    const second = spawnPsql(
      harnessDb,
      `begin;\n${paymentSql('e7000000-0000-4000-8000-000000000002', ids.paymentRequest, 600, 'RACE-2')}\ncommit;`,
    )
    const [firstResult, secondResult] = await Promise.all([first, second])
    if (firstResult.status !== 0) {
      throw new Error(`payment race winner failed:\n${firstResult.stderr}`)
    }
    if (
      secondResult.status === 0
      || !/Payment (?:exceeds|cannot exceed) the outstanding balance/i.test(secondResult.stderr)
    ) {
      throw new Error(
        `payment race loser must be rejected for overpayment:\n${secondResult.stderr}`,
      )
    }
    const state = mustRunPsql(
      harnessDb,
      [
        '-Atc',
        `select (amount_paid = 600)::text || '|' || payment_status || '|' || (
           select count(*) from public.payment_history
           where service_request_id = '${ids.paymentRequest}'
         ) from public.service_requests where id = '${ids.paymentRequest}'`,
      ],
      undefined,
      'payment race state check',
    ).trim()
    if (state !== 'true|partial|1') {
      throw new Error(`payment race produced unexpected state ${state}`)
    }
    console.log('  concurrency: payment recording serialized (no overpayment)')
  }

  // 3. Simultaneous retries with the same operation ID must return one row.
  {
    const operationId = 'e7000000-0000-4000-8000-000000000003'
    const first = spawnPsql(
      harnessDb,
      `begin;\n${paymentSql(operationId, ids.duplicatePaymentRequest, 250, 'RETRY-RACE')}\nselect pg_sleep(1.5);\ncommit;`,
    )
    await sleep(300)
    const second = spawnPsql(
      harnessDb,
      `begin;\n${paymentSql(operationId, ids.duplicatePaymentRequest, 250, 'RETRY-RACE')}\ncommit;`,
    )
    const [firstResult, secondResult] = await Promise.all([first, second])
    if (firstResult.status !== 0 || secondResult.status !== 0) {
      throw new Error(`same-operation retry race failed:\n${firstResult.stderr}\n${secondResult.stderr}`)
    }
    const firstId = firstResult.stdout.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0]
    const secondId = secondResult.stdout.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0]
    const state = mustRunPsql(
      harnessDb,
      ['-Atc', `select pg_catalog.trim_scale(amount_paid)::text || '|' || (select count(*) from public.payment_history where operation_id = '${operationId}') || '|' || (select state from public.bo_payment_operation_ledger where operation_id = '${operationId}') from public.service_requests where id = '${ids.duplicatePaymentRequest}'`],
      undefined,
      'same operation retry state check',
    ).trim()
    if (!firstId || firstId !== secondId || state !== '250|1|recorded') {
      throw new Error(`same-operation retry race produced ${firstId}|${secondId}|${state}`)
    }
    console.log('  concurrency: same payment operation returned one ledger-backed row')
  }

  // 4. Simultaneous photo appends must respect the five-photo cap.
  {
    const first = spawnPsql(
      harnessDb,
      `begin;\n${photoSql('00000000-0000-4000-8000-000000000005.jpg')}\nselect pg_sleep(1.5);\ncommit;`,
    )
    await sleep(300)
    const second = spawnPsql(
      harnessDb,
      `begin;\n${photoSql('00000000-0000-4000-8000-000000000006.jpg')}\ncommit;`,
    )
    const [firstResult, secondResult] = await Promise.all([first, second])
    if (firstResult.status !== 0 || !/\bt\b/.test(firstResult.stdout)) {
      throw new Error(`photo race winner must append:\n${firstResult.stderr}\n${firstResult.stdout}`)
    }
    if (secondResult.status !== 0 || !/\bf\b/.test(secondResult.stdout)) {
      throw new Error(
        `photo race loser must return false at the cap:\n${secondResult.stderr}\n${secondResult.stdout}`,
      )
    }
    const photoState = mustRunPsql(
      harnessDb,
      [
        '-Atc',
        `select cardinality(photo_paths) || '|' || (photo_paths @> array['${ids.photoRequest}/00000000-0000-4000-8000-000000000005.jpg']) || '|' || (photo_paths @> array['${ids.photoRequest}/00000000-0000-4000-8000-000000000006.jpg']) from public.service_requests where id = '${ids.photoRequest}'`,
      ],
      undefined,
      'photo race state check',
    ).trim()
    if (photoState !== '5|true|false') {
      throw new Error(`photo race produced unexpected state ${photoState}`)
    }
    console.log('  concurrency: photo append serialized (five-photo cap enforced)')
  }

  mustRunPsql(
    harnessDb,
    [],
    `begin;
delete from public.service_requests where id in ('${ids.request}', '${ids.photoRequest}');
delete from auth.users where id in ('${ids.admin}', '${ids.userA}', '${ids.userB}');
commit;`,
    'concurrency cleanup',
  )
}

function parseArguments(argv) {
  const options = {
    applyOnly: false,
    noTests: false,
    skipConcurrency: false,
    stage: null,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--apply-only') {
      options.applyOnly = true
      continue
    }
    if (argument === '--no-tests') {
      options.noTests = true
      continue
    }
    if (argument === '--skip-concurrency') {
      options.skipConcurrency = true
      continue
    }
    if (argument === '--stage') {
      const value = argv[index + 1]
      index += 1
      if (!value || !['1', '2', '3'].includes(value)) {
        throw new Error('--stage requires 1, 2, or 3')
      }
      options.stage = Number(value)
      continue
    }
    if (argument.startsWith('--stage=')) {
      const value = argument.slice('--stage='.length)
      if (!['1', '2', '3'].includes(value)) {
        throw new Error('--stage requires 1, 2, or 3')
      }
      options.stage = Number(value)
      continue
    }
    throw new Error(`Unknown argument: ${argument}`)
  }
  return options
}

async function runStageTests(stage) {
  const helpersPath = path.join(repoRoot, 'scripts', 'sql-tests', '00-helpers.sql')
  if (!existsSync(helpersPath)) {
    throw new Error(`Stage SQL helper file not found: ${helpersPath}`)
  }
  await runSqlTestFile(helpersPath)

  const stageDir = path.join(repoRoot, 'scripts', 'sql-tests', 'stages')
  if (!existsSync(stageDir)) {
    throw new Error(`Stage SQL test directory not found: ${stageDir}`)
  }
  const { readdir } = await import('node:fs/promises')
  const prefix = `stage-${stage}-`
  const files = (await readdir(stageDir))
    .filter((name) => name.startsWith(prefix) && name.endsWith('.sql'))
    .sort()
  if (!files.length) {
    throw new Error(`No stage-${stage} SQL test files found in ${stageDir}`)
  }
  for (const file of files) {
    console.log(`Running stage ${stage} SQL tests: ${file}`)
    await runSqlTestFile(path.join(stageDir, file))
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const stageMode = options.stage !== null
  const plannedMigrations = stageMode
    ? stageMigrationsThrough(options.stage)
    : migrations

  console.log(`psql: ${psqlBin}`)
  console.log(`isolated cluster: ${pgHost}:${pgPort} (user ${pgUser})`)
  console.log(`harness database: ${harnessDb}`)
  if (stageMode) {
    console.log(
      `mode: stage ${options.stage} bridge rehearsal (skips local-only 0813/0814 migrations to mirror production legacy policies; applies ${plannedMigrations.length} migrations)`,
    )
  } else {
    console.log(`mode: canonical fresh-database rehearsal (${plannedMigrations.length} standard migrations)`)
  }

  ensureDatabase()
  console.log('Resetting harness schemas and installing Supabase-compatible stubs...')
  resetHarnessDatabase()

  console.log('Applying migrations in dependency order...')
  applyMigrations(plannedMigrations)
  console.log(`Applied ${plannedMigrations.length} standard migrations successfully.`)
  if (!stageMode) {
    const reconciliationMigrations = [
      { repo: 'power-pilot', file: '20261218185659_reconcile_staging_schema_payment.sql' },
      { repo: 'customer', file: '20261222110000_reconcile_staging_booking_security.sql' },
      { repo: 'power-pilot', file: '20261222120000_reconcile_document_lifecycle.sql' },
      { repo: 'power-pilot', file: '20261222140000_reconcile_invoice_payment_state.sql' },
      { repo: 'power-pilot', file: '20261222150000_job_status_history.sql' },
      { repo: 'power-pilot', file: '20261222160000_link_quotations_to_existing_jobs.sql' },
    ]
    const snapshot = `
create table public._stage2_reconciliation_snapshot(state jsonb not null);
insert into public._stage2_reconciliation_snapshot(state)
select jsonb_build_object(
 'booking',(select to_jsonb(r) from public.service_requests r where id='d9000000-0000-4000-8000-000000000001'),
 'customer',(select to_jsonb(c) from public.customers c where id='d9000000-0000-4000-8000-000000000002'),
 'job',(select to_jsonb(j) from public.jobs j where id='d9000000-0000-4000-8000-000000000004'),
 'quotation',(select to_jsonb(q) from public.quotations q where id='d9000000-0000-4000-8000-000000000003'),
 'invoice',(select to_jsonb(i) from public.invoices i where id='d9000000-0000-4000-8000-000000000005'),
 'items',(select coalesce(jsonb_agg(to_jsonb(d) order by d.id),'[]'::jsonb) from public.document_items d where d.id='d9000000-0000-4000-8000-000000000006'),
 'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) from public.payment_history p where p.service_request_id='d9000000-0000-4000-8000-000000000001'),
 'ledger',(select coalesce(jsonb_agg(to_jsonb(l) order by l.operation_id),'[]'::jsonb) from public.bo_payment_operation_ledger l where l.service_request_id='d9000000-0000-4000-8000-000000000001'),
 'payment_triggers',(select coalesce(jsonb_agg(jsonb_build_array(t.tgname,t.tgfoid::regprocedure::text,t.tgenabled,t.tgtype) order by t.tgname),'[]'::jsonb) from pg_trigger t where t.tgrelid='public.payment_history'::regclass and t.tgname in ('bo_payment_history_enforce_operation_ledger','bo_payment_history_mark_operation_recorded','bo_payment_operation_immutable') and not t.tgisinternal),
 'policies',(select coalesce(jsonb_agg(jsonb_build_array(p.tablename,p.policyname,p.roles,p.cmd,p.qual,p.with_check) order by p.tablename,p.policyname),'[]'::jsonb) from pg_policies p where p.schemaname='public' and p.tablename in ('service_requests','payment_history','bo_payment_operation_ledger')),
 'functions',(select coalesce(jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,p.prosrc,p.prosecdef,p.proconfig) order by p.oid::regprocedure::text),'[]'::jsonb) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('bo_record_service_request_payment','bo_enforce_payment_operation_ledger','bo_mark_payment_operation_recorded','bo_prevent_payment_operation_mutation','bo_force_service_request_ownership','bo_claim_request','bo_edge_claim_customer_request','bo_snapshot_document_revision','bo_invoice_quotation_job_link','bo_keep_approved_quotation_lifecycle','bo_check_quotation_job','bo_link_invoice_to_new_quotation_job','bo_copy_quotation_price_inputs')),
 'constraints',(select coalesce(jsonb_agg(jsonb_build_array(c.conrelid::regclass::text,c.conname,pg_get_constraintdef(c.oid),c.convalidated) order by c.conrelid::regclass::text,c.conname),'[]'::jsonb) from pg_constraint c where c.conname in ('service_requests_customer_id_fkey','customers_auth_user_id_fkey','jobs_quotation_id_fkey','bo_invoices_quotation_unique')),
 'grants',(select coalesce(jsonb_agg(jsonb_build_array(g.table_schema,g.table_name,g.grantee,g.privilege_type) order by g.table_schema,g.table_name,g.grantee,g.privilege_type),'[]'::jsonb) from information_schema.role_table_grants g where g.table_schema='public' and g.table_name in ('service_requests','customers','jobs','quotations','invoices','document_items','payment_history','bo_payment_operation_ledger'))
);`
    mustRunPsql(harnessDb, [], snapshot, 'snapshot reconciled staging-gap fixture state')
    for (const entry of reconciliationMigrations) {
      mustRunPsql(
        harnessDb,
        ['-f', migrationPath(entry)],
        undefined,
        `idempotent reapply ${entry.file}`,
      )
    }
    const compare = `do $$ declare current_state jsonb; expected_state jsonb; begin
      select state into expected_state from public._stage2_reconciliation_snapshot;
      select jsonb_build_object(
       'booking',(select to_jsonb(r) from public.service_requests r where id='d9000000-0000-4000-8000-000000000001'),
       'customer',(select to_jsonb(c) from public.customers c where id='d9000000-0000-4000-8000-000000000002'),
       'job',(select to_jsonb(j) from public.jobs j where id='d9000000-0000-4000-8000-000000000004'),
       'quotation',(select to_jsonb(q) from public.quotations q where id='d9000000-0000-4000-8000-000000000003'),
       'invoice',(select to_jsonb(i) from public.invoices i where id='d9000000-0000-4000-8000-000000000005'),
       'items',(select coalesce(jsonb_agg(to_jsonb(d) order by d.id),'[]'::jsonb) from public.document_items d where d.id='d9000000-0000-4000-8000-000000000006'),
       'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) from public.payment_history p where p.service_request_id='d9000000-0000-4000-8000-000000000001'),
       'ledger',(select coalesce(jsonb_agg(to_jsonb(l) order by l.operation_id),'[]'::jsonb) from public.bo_payment_operation_ledger l where l.service_request_id='d9000000-0000-4000-8000-000000000001'),
       'payment_triggers',(select coalesce(jsonb_agg(jsonb_build_array(t.tgname,t.tgfoid::regprocedure::text,t.tgenabled,t.tgtype) order by t.tgname),'[]'::jsonb) from pg_trigger t where t.tgrelid='public.payment_history'::regclass and t.tgname in ('bo_payment_history_enforce_operation_ledger','bo_payment_history_mark_operation_recorded','bo_payment_operation_immutable') and not t.tgisinternal),
       'policies',(select coalesce(jsonb_agg(jsonb_build_array(p.tablename,p.policyname,p.roles,p.cmd,p.qual,p.with_check) order by p.tablename,p.policyname),'[]'::jsonb) from pg_policies p where p.schemaname='public' and p.tablename in ('service_requests','payment_history','bo_payment_operation_ledger')),
       'functions',(select coalesce(jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,p.prosrc,p.prosecdef,p.proconfig) order by p.oid::regprocedure::text),'[]'::jsonb) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('bo_record_service_request_payment','bo_enforce_payment_operation_ledger','bo_mark_payment_operation_recorded','bo_prevent_payment_operation_mutation','bo_force_service_request_ownership','bo_claim_request','bo_edge_claim_customer_request','bo_snapshot_document_revision','bo_invoice_quotation_job_link','bo_keep_approved_quotation_lifecycle','bo_check_quotation_job','bo_link_invoice_to_new_quotation_job','bo_copy_quotation_price_inputs')),
       'constraints',(select coalesce(jsonb_agg(jsonb_build_array(c.conrelid::regclass::text,c.conname,pg_get_constraintdef(c.oid),c.convalidated) order by c.conrelid::regclass::text,c.conname),'[]'::jsonb) from pg_constraint c where c.conname in ('service_requests_customer_id_fkey','customers_auth_user_id_fkey','jobs_quotation_id_fkey','bo_invoices_quotation_unique')),
       'grants',(select coalesce(jsonb_agg(jsonb_build_array(g.table_schema,g.table_name,g.grantee,g.privilege_type) order by g.table_schema,g.table_name,g.grantee,g.privilege_type),'[]'::jsonb) from information_schema.role_table_grants g where g.table_schema='public' and g.table_name in ('service_requests','customers','jobs','quotations','invoices','document_items','payment_history','bo_payment_operation_ledger'))
      ) into current_state;
      if current_state is distinct from expected_state then raise exception 'Same-state migration reapply changed fixture data or protected catalog state.'; end if;
      drop table public._stage2_reconciliation_snapshot;
    end $$;`
    mustRunPsql(harnessDb, [], compare, 'verify same-state reconciliation idempotency')
    console.log('  reconciliation and audit migrations reapplied on the same state; protected rows and catalog fingerprint unchanged')
  }

  if (options.applyOnly || options.noTests) return

  if (stageMode) {
    await runStageTests(options.stage)
    return
  }

  const testDir = path.join(repoRoot, 'scripts', 'sql-tests')
  if (!existsSync(testDir)) {
    console.log('No scripts/sql-tests directory found; skipping SQL test files.')
    return
  }
  const { readdir } = await import('node:fs/promises')
  const files = (await readdir(testDir)).filter((name) => name.endsWith('.sql')).sort()
  for (const file of files) {
    console.log(`Running SQL tests: ${file}`)
    await runSqlTestFile(path.join(testDir, file))
  }

  const paymentOperationTest = path.join(
    powerPilotDir,
    'tests',
    'payment-operation-idempotency.sql',
  )
  if (!existsSync(paymentOperationTest)) {
    throw new Error(`Power-Pilot payment idempotency SQL test not found: ${paymentOperationTest}`)
  }
  console.log('Running Power-Pilot SQL tests: payment-operation-idempotency.sql')
  await runSqlTestFile(paymentOperationTest)

  const paymentCompatibilityTest = path.join(
    powerPilotDir,
    'tests',
    'payment-legacy-compatibility.sql',
  )
  if (!existsSync(paymentCompatibilityTest)) {
    throw new Error(`Power-Pilot payment compatibility SQL test not found: ${paymentCompatibilityTest}`)
  }
  console.log('Running Power-Pilot SQL tests: payment-legacy-compatibility.sql')
  await runSqlTestFile(paymentCompatibilityTest)

  const technicianAvailabilityTest = path.join(
    powerPilotDir,
    'tests',
    'technician-job-availability.sql',
  )
  if (!existsSync(technicianAvailabilityTest)) {
    throw new Error(`Power-Pilot technician availability SQL test not found: ${technicianAvailabilityTest}`)
  }
  console.log('Running Power-Pilot SQL tests: technician-job-availability.sql')
  await runSqlTestFile(technicianAvailabilityTest)

  for (const file of [
    'document-integrity.sql',
    'document-workflow.sql',
    'document-priced-workflow.sql',
    'quotation-lifecycle.sql',
    'invoice-payment-reconciliation.sql',
    'job-status-history.sql',
    'booking-to-payment-integration.sql',
  ]) {
    const documentTest = path.join(powerPilotDir, 'tests', file)
    if (!existsSync(documentTest)) {
      throw new Error(`Power-Pilot document lifecycle SQL test not found: ${documentTest}`)
    }
    console.log(`Running Power-Pilot SQL tests: ${file}`)
    await runSqlTestFile(documentTest)
  }

  if (!options.skipConcurrency) {
    console.log('Running real-database concurrency checks...')
    await runConcurrencyTests()
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
