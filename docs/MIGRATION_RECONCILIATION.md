# Migration Reconciliation and Reproducible Migration Plan

This document records the shared migration lineage between B.O Customer-App and
B.O Power-Pilot, the production/staging reconciliation gaps, the local
reproducible migration plan, and the read-only checks required before any
approved production migration is applied.

Nothing in this document authorizes a remote write. Do not run
`supabase db push`, `supabase migration repair`, or manual DDL against production
or staging until the production effective catalog and data have been verified
read-only, backup/restore evidence is approved, and the plan is approved. Remote
migration `20261218184425` has been identified read-only as
`20261218184425_revoke_elevated_public_table_privileges.sql` (Section 3);
identification does not authorize execution.

## 1. Shared project facts

- Production Supabase project ref: `spnhijwecvqpjaobnsrg` (shared by Customer-App
  and Power-Pilot).
- Staging project ref: `lmvxwdienyzdkrghoumd` (schema-divergent; do not treat
  its migration history as proof of schema state and do not use it as a blind
  `supabase db push` target).
- Both repositories contribute migrations to the same `public` schema and the
  same `supabase_migrations.schema_migrations` history table.
- Migration history is not proof of schema state. Always inspect the effective
  catalog (functions, grants, policies, triggers, indexes, columns) with
  read-only queries.
- The dependency-ordered fresh/rehearsal inventory is **29 standard migrations**:
  13 from Customer-App and 16 from Power-Pilot. The release-gated payment
  retirement draft is outside `supabase/migrations/` and is rehearsed separately.

## 2. Local migration inventory

### Customer-App (`supabase/migrations/`)

| Migration | Role |
| --- | --- |
| `20261205082125_create_customer_app_schema.sql` | Early local bootstrap; not recorded in shared production history. Do not replay blindly. |
| `20261205082804_reference_default_and_storage_policy.sql` | Early local bootstrap (reference default, legacy storage upload policy, broad column grants). Superseded by later hardening; do not replay blindly. |
| `20261205082815_narrow_remaining_grants.sql` | Early local bootstrap grant narrowing. Superseded by later hardening; do not replay blindly. |
| `20261205085141_connect_customer_app_to_power_pilot.sql` | Applied locally and remotely. |
| `20261205085535_sync_customers_from_service_requests.sql` | Applied locally and remotely. Customer directory sync trigger/backfill. |
| `20261205090048_harden_service_request_trigger.sql` | Applied locally and remotely. Keeps legacy/canonical electrician fields in sync. |
| `20261205090509_default_customer_request_credentials.sql` | Applied locally and remotely. Reference/access-token defaults. |
| `20261208130000_atomic_photo_path_append.sql` | Local-only history. Creates single-photo `bo_append_customer_photo`; superseded by `20261208140000`. |
| `20261208140000_require_turnstile_for_public_requests.sql` | Local-only history. Drops direct booking/photo/storage write paths and creates `bo_append_customer_photos` (plural). Effects are re-asserted/superseded by `20261218190000` and `20261220190000`. |
| `20261218190000_production_edge_api_prerequisites.sql` | Required. Private nonce/rate-limit storage, Edge security RPCs, photo append RPC, portal `SECURITY DEFINER` prerequisite guard, revokes `private` schema access. |
| `20261220190000_reconcile_direct_write_security.sql` | Required. Closes direct customer INSERT/UPDATE/DELETE, legacy message inserts, storage writes, RLS-bypassing table privileges; preserves admin/portal paths; catalog postflight assertions. |
| `20261220200000_preserve_service_role_booking_ownership.sql` | Required. Ownership trigger clears spoofed/unverified ownership and preserves verified service-role booking ownership; postflight assertions. |
| `20261220300000_harden_customer_request_claim.sql` | Required. Service-role-only atomic `bo_edge_claim_customer_request`, cross-account customer-link guard, tightened authenticated `bo_claim_request`, postflight assertions. |

### Power-Pilot (`../bo-power-pilot/supabase/migrations/`)

| Migration | Role |
| --- | --- |
| `20261204173520_create_bo_core_schema.sql` | Core schema (`service_requests`, photos bucket, etc.). |
| `20261205120000_add_power_pilot_admin_tables.sql` | Admin tables (`customers`, `jobs`, `quotations`, `invoices`, `messages`, `notifications`, etc.). |
| `20261205130000_atomic_inventory_movements.sql` | Admin inventory RPCs. |
| `20261205140000_atomic_service_request_payments.sql` | Payment RPC. |
| `20261205150000_atomic_document_save.sql` | Quotation/invoice save RPC. |
| `20261205160000_atomic_inventory_item_creation.sql` | Inventory item creation RPC. |
| `20261205170000_atomic_job_creation.sql` | Initial job creation RPC (replaced by `20261217190000`). |
| `20261205210000_add_missing_foreign_key_indexes.sql` | Indexes. |
| `20261205211000_optimize_rls_policy_initplans.sql` | RLS policy optimization. |
| `20261207213428_atomic_quote_conversion.sql` | Quote conversion RPC. Matches the remote `20261207213428` entry. |
| `20261217190000_admin_request_contract_hardening.sql` | Required prerequisite. Admin contract hardening, admin policies/grants, job RPCs, booking/message/location triggers, storage bucket policy. |
| `20261218090000_customer_portal_and_booking_integrity.sql` | Required prerequisite. Canonical `SECURITY DEFINER` portal RPCs (`bo_claim_customer_records`, `bo_claim_request`, `bo_customer_portal_data`), ownership trigger, owner SELECT policy, hardened payment/quotation RPCs. Re-grants direct booking/message/location privileges that Customer-App `20261220190000` must close afterward. |
| `20261221120000_invoice_quotation_integrity.sql` | Required document integrity migration. Adds unique partial index `bo_invoices_quotation_unique` on non-null `invoices.quotation_id`; validates quotation/customer/job relationships and fills an existing linked job; allows draft/sent/approved quotations for new linked invoices and rejects converted/rejected ones. Requires Power-Pilot through `20261218090000`, `bo_jobs_quotation_unique`, `bo_convert_quotation(uuid,text)`, and existing invoice/job quotation columns. |
| `20261221130000_quotation_downstream_lifecycle.sql` | Required lifecycle migration. Keeps newly approved quotations approved after conversion, preserves legacy draft/sent conversions as `converted`, links an existing invoice to a newly created job, and enforces job quotation/customer integrity. Requires `20261221120000`. Does not replace `bo_convert_quotation`; duplicate conversion prevention remains in the existing RPC plus unique indexes. Historical converted quotations remain unchanged. |
| `20261221140000_document_pricing_history.sql` | Required pricing/history migration. Adds nullable line pricing inputs and empty revision arrays to existing documents, snapshot triggers, the hardened `bo_save_document_priced` RPC, and conversion price-input copy. Requires `20261221130000` and `bo_save_document(text,uuid,uuid,numeric,date,date,text,jsonb)`. Existing records keep unknown original prices and empty revision history; no historical revisions are invented. |
| `20261221150000_payment_operation_idempotency.sql` | Required payment bridge migration. Preserves nullable historical `payment_history.operation_id`, the partial unique index, operation ledger, and three validation triggers; installs the operation-aware seven-argument payment RPC and keeps the legacy six-argument RPC as an authenticated wrapper into the same ledger-backed RPC. Updated callers supply and reuse the same operation UUID for retries. |

Release-gated draft (not part of the standard migration inventory):
`../bo-power-pilot/supabase/release-gated/retire_legacy_payment_rpc.draft.sql`.
Only after updated-client deployment, an approved observation window with no
legacy calls, and release-owner approval, promote its SQL into a newly
timestamped file in `supabase/migrations/`. A standard migration command cannot
discover the draft in its current location.

## 3. Remote history findings

Recorded from prior read-only `supabase migration list` checks and local
reconciliation:

- Local and remote: `20261205085141`, `20261205085535`, `20261205090048`,
  `20261205090509`.
- Remote-only: `20261202145440`, `20261204214734`, `20261204214956`,
  `20261205201758`, `20261205201916`, `20261205202000`, `20261205202134`,
  `20261205205412`, `20261205205524`, `20261205213624`, `20261205213752`,
  `20261205213825`, `20261205213954`, `20261207213428`, `20261218184425`.
- Local-only Customer-App: `20261205082125`, `20261205082804`,
  `20261205082815`, `20261208130000`, `20261208140000`, `20261218190000`,
  `20261220190000`, `20261220200000`, `20261220300000`.
- Local-only Power-Pilot (new, not applied remotely): `20261221120000`,
  `20261221130000`, `20261221140000`, `20261221150000` (plus any other not yet applied entries
  established by a fresh read-only check).
- The coordinated read-only recheck on 2026-12-21 confirmed that production's
  recorded migration history still does not contain Power-Pilot
  `20261217190000` or `20261218090000`, Customer-App `20261218190000`, or the
  later local hardening/document migrations. Current catalog findings are below.
  Recheck history and effective catalog immediately before any approved release.

### Remote migration `20261218184425` (identified read-only)

Authorized read-only production inspection identified remote-only migration
`20261218184425` as:

- Name: `revoke_elevated_public_table_privileges`
  (`20261218184425_revoke_elevated_public_table_privileges.sql`)
- Effect: `REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON ALL TABLES IN
  SCHEMA public FROM anon, authenticated;`

The earlier local searches found no matching file in either repository, sibling
local copies, or git history because the file is remote-only. Its identification
accounts for the unknown migration, but it does not replace verification of the
effective production grants in `public`. Confirm that the revocations are
present in the production catalog and account for them in the approved plan.
Do not assume it is equivalent to Power-Pilot `20261218090000`.

### Staging findings (read-only, not an approved rehearsal target)

Read-only inspection found staging `lmvxwdienyzdkrghoumd` is schema-divergent
and unsafe for a blind `supabase db push`:

- Staging migration `20261211080022` adds nullable UUID
  `payment_history.operation_id` with no default and a partial unique index.
  Its operation ledger and three validation triggers reject inserts without a
  reserved operation ID. The legacy six-argument payment RPC omits that value;
  staging also has a seven-argument operation-aware RPC. The local forward
  migration `20261221150000` and updated Power-Pilot callers align the shared
  contract with that ledger. This correction is local only and has not been
  applied to staging or production.
- Staging lacks `service_requests.customer_id`, `jobs.quotation_id`,
  `customers.auth_user_id`, and the portal/claim/ownership functions.
- Legacy token-authorized request INSERT/DELETE policies remain in the staging
  catalog. The checked `service_requests` table did not grant those operations
  to `anon` or `authenticated`, but policy cleanup is still part of the required
  reconciliation.
- Earlier inspection recorded no physical backups listed and PITR disabled.
  Backup/PITR status was not returned by project metadata in the 2026-12-21
  recheck; confirm current status with the owner before hosted work.

Any hosted rehearsal requires an explicit controlled package and approved target; do
not apply the full migration set to staging without reconciling these conflicts.

### Current read-only hosted snapshot (2026-12-21 18:59–19:10 UTC)

Supabase project metadata reports both projects active and healthy on
PostgreSQL 17. Production is `spnhijwecvqpjaobnsrg` (17.11.0.018); staging is
`lmvxwdienyzdkrghoumd` (17.12.0.002). No hosted objects or data were changed.

Production migration history currently ends at
`20261218184425_revoke_elevated_public_table_privileges`. Staging has a separate
numbering/lineage and ends at
`20261218185658_revoke_postgres_default_public_table_privileges`; it also
contains custom entries including `20261211080022`. Do not infer schema
equivalence from migration names or versions.

| Required effect | Production | Staging |
| --- | --- | --- |
| `service_requests.customer_id` | Missing | Missing |
| `jobs.quotation_id` | Missing | Missing |
| `customers.auth_user_id` | Present | Missing |
| Portal claim/data RPCs | Present, but all three are `SECURITY INVOKER`; required canonical `SECURITY DEFINER` state is absent | Missing |
| `bo_edge_claim_customer_request(uuid,text,uuid)` | Missing | Missing |
| Document pricing columns/revision history and `bo_save_document_priced(...)` | Missing | Missing |
| `bo_save_document(...)` and `bo_convert_quotation(...)` | Present | Present |

Production still has the legacy authenticated request INSERT policy and grant,
the legacy anon request/message/photo policies, and the old admin request-update
policy. Current table grants make some anon policy paths ineffective (`anon`
has no request INSERT/UPDATE grant), but the authenticated request INSERT path
is granted. Broad anon INSERT/UPDATE grants also remain on several
customer/job/document tables; their observed RLS policies are admin-only, so
revoke the unnecessary grants before release as required by Customer-App
`20261220190000`.

Aggregate invoice preflight returned zero duplicate invoice-to-quotation
groups, zero invoice/quotation customer mismatches, and zero invoice/job
customer mismatches in both projects. Job quotation-link checks could not run
because `jobs.quotation_id` is absent. These counts do not replace preflight for
totals, historical quotation statuses, policies, triggers, indexes, and function
definitions.

Supabase reports `bo-api` active at version 11 in production (updated
2026-12-07) and version 6 in staging (updated 2026-12-12). Metadata does not
prove source equivalence with the checkpointed Customer-App function. The
local claim endpoint requires `bo_edge_claim_customer_request`, absent in both
environments. Cloudflare reports the `bradley-electrical` Worker deployment was
created 2026-12-18; its deployed source was not compared with the checkpointed
Worker code, so source equivalence remains unverified.
The workspace's generated Supabase CLI link metadata points to staging; keep
that `.temp` state excluded and verify targets before any future CLI operation.

The available project metadata did not report backup/PITR status. Earlier
staging backup notes remain historical findings, not current restore-readiness
confirmation. Obtain current backup identifiers, retention, tested restore
evidence, and recovery approval from the release owner.

### Applied vs pending effects that must be verified, not assumed

Because migration history is not schema proof, the following effective state
must be inspected read-only in production before applying anything:

1. Whether Power-Pilot `20261217190000` effects exist (admin policies, admin
   column/table grants, hardened job RPCs, message/location triggers, storage
   bucket settings).
2. Whether Power-Pilot `20261218090000` effects exist (portal RPCs are
   `SECURITY DEFINER`, ownership trigger exists/enabled, owner SELECT policy
   exists, payment/quotation RPC guards exist).
3. Whether any of the local-only Customer-App effects already exist (photo
   append RPC, dropped direct write policies, revoked client write grants).
4. Whether the three document migrations exist and match their expected
   definitions:
   - `20261221120000`: `bo_invoices_quotation_unique`,
     `bo_invoice_quotation_job_link()` and trigger.
   - `20261221130000`: `bo_keep_approved_quotation_lifecycle()`,
     `bo_check_quotation_job()`, `bo_link_invoice_to_new_quotation_job()` and
     their triggers.
   - `20261221140000`: nullable pricing columns on `document_items`,
     `revision_history` on `quotations`/`invoices`,
     `bo_snapshot_document_revision()`, `bo_save_document_priced(...)` security
     settings/grants, `bo_copy_quotation_price_inputs()` and triggers.
5. Production historical data exceptions: duplicate non-null
   `invoices.quotation_id`/`jobs.quotation_id` values, mismatched
   quotation/customer/job links, historical `converted` quotations, and existing
   document totals. Resolve exceptions through an approved data plan.
6. The full effective policy/grant/function/trigger state compared with the
   postflight assertions in Customer-App `20261220190000`, `20261220200000`,
   `20261220300000`, and the local SQL test suites.

## 4. Reproducible migration order

### 4.1 Full dependency order for a fresh database or isolated rehearsal

This is the order validated locally by `scripts/local-db-harness.mjs` (30
migrations) on a fresh isolated PostgreSQL 19 cluster with Supabase-compatible
`auth`/`storage` stubs:

1. Power-Pilot `20261204173520_create_bo_core_schema.sql`
2. Customer-App `20261205082125_create_customer_app_schema.sql`
3. Customer-App `20261205082804_reference_default_and_storage_policy.sql`
4. Customer-App `20261205082815_narrow_remaining_grants.sql`
5. Customer-App `20261205085141_connect_customer_app_to_power_pilot.sql`
6. Power-Pilot `20261205120000_add_power_pilot_admin_tables.sql`
7. Customer-App `20261205085535_sync_customers_from_service_requests.sql`
8. Customer-App `20261205090048_harden_service_request_trigger.sql`
9. Customer-App `20261205090509_default_customer_request_credentials.sql`
10. Power-Pilot `20261205130000_atomic_inventory_movements.sql`
11. Power-Pilot `20261205140000_atomic_service_request_payments.sql`
12. Power-Pilot `20261205150000_atomic_document_save.sql`
13. Power-Pilot `20261205160000_atomic_inventory_item_creation.sql`
14. Power-Pilot `20261205170000_atomic_job_creation.sql`
15. Power-Pilot `20261205210000_add_missing_foreign_key_indexes.sql`
16. Power-Pilot `20261205211000_optimize_rls_policy_initplans.sql`
17. Power-Pilot `20261207213428_atomic_quote_conversion.sql`
18. Customer-App `20261208130000_atomic_photo_path_append.sql`
19. Customer-App `20261208140000_require_turnstile_for_public_requests.sql`
20. Power-Pilot `20261217190000_admin_request_contract_hardening.sql`
21. Power-Pilot `20261218090000_customer_portal_and_booking_integrity.sql`
22. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
23. Customer-App `20261220190000_reconcile_direct_write_security.sql`
24. Customer-App `20261220200000_preserve_service_role_booking_ownership.sql`
25. Customer-App `20261220300000_harden_customer_request_claim.sql`
26. Power-Pilot `20261221120000_invoice_quotation_integrity.sql`
27. Power-Pilot `20261221130000_quotation_downstream_lifecycle.sql`
28. Power-Pilot `20261221140000_document_pricing_history.sql`
29. Power-Pilot `20261221150000_payment_operation_idempotency.sql` (bridge)

Notes:

- Do not blindly filename-sort all migrations across both repositories: early
  Customer-App bootstrap migrations depend on Power-Pilot core columns
  (`phone`, `problem`, `latitude`, `longitude`) and must run before Power-Pilot
  admin tables, while the customer-sync migration depends on those admin tables.
- Never replay early local-only bootstrap migrations (`20261205082125`,
  `20261205082804`, `20261205082815`) against the shared production project.
- Never re-run Power-Pilot `20261218090000` after Customer-App `20261220190000`:
  it re-grants direct client booking/message/location privileges that
  `20261220190000` closes.
- Power-Pilot `20261221120000` requires Power-Pilot through `20261218090000`,
  existing `bo_jobs_quotation_unique`, `bo_convert_quotation(uuid,text)`, and
  existing invoice/job quotation columns. Reconcile duplicate non-null invoice
  quotation references before creating `bo_invoices_quotation_unique`.
- Power-Pilot `20261221130000` requires `20261221120000`. It keeps approved
  quotations approved after conversion, leaves legacy draft/sent conversions as
  `converted`, links an existing invoice to a newly created job, and does not
  replace `bo_convert_quotation`. Duplicate conversion prevention relies on the
  existing RPC checks plus unique quotation indexes.
- Power-Pilot `20261221140000` requires `20261221130000` and
  `bo_save_document(text,uuid,uuid,numeric,date,date,text,jsonb)`. It is
  additive for existing rows (unknown pricing inputs remain null; existing
  `revision_history` starts empty). Deploy the updated Power-Pilot client only
  after this migration; older clients remain compatible through the legacy
  `bo_save_document` RPC.
- Linked invoices/jobs accept draft, sent, or approved quotations; converted and
  rejected quotations are rejected for new links. Historical converted
  quotations remain unchanged and cannot receive new linked invoices/jobs.

### 4.2 Production pending sequence (after read-only verification and approval)

Only apply migrations that read-only catalog inspection proves are missing or
whose effects are not already present. For the expected production state, the
pending order is:

1. Power-Pilot `20261217190000_admin_request_contract_hardening.sql` (if missing)
2. Power-Pilot `20261218090000_customer_portal_and_booking_integrity.sql` (if missing)
3. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
4. Customer-App `20261220190000_reconcile_direct_write_security.sql`
5. Customer-App `20261220200000_preserve_service_role_booking_ownership.sql`
6. Customer-App `20261220300000_harden_customer_request_claim.sql`
7. Power-Pilot `20261221120000_invoice_quotation_integrity.sql`
8. Power-Pilot `20261221130000_quotation_downstream_lifecycle.sql`
9. Power-Pilot `20261221140000_document_pricing_history.sql`

If read-only inspection finds that `20261218184425` or any other migration
already applied some or all of these effects, adjust the plan with a new forward
corrective migration. Do not edit an already-applied migration in place and do
not rewrite migration history. Do not use blind `supabase db push`; staging is
schema-divergent and not an approved rehearsal target.

## 5. Read-only production inspection commands

Run with an authorized read-only connection/CLI session (explicit read-only
transaction). Do not paste credentials into source files, chat, or logs.

Migration history:

```sql
select version, name
from supabase_migrations.schema_migrations
order by version;
```

Function security and execute privileges:

```sql
select
  p.oid::regprocedure as signature,
  p.prosecdef,
  p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'bo_claim_customer_records',
    'bo_claim_request',
    'bo_customer_portal_data',
    'bo_consume_edge_proxy_nonce',
    'bo_consume_edge_rate_limits',
    'bo_append_customer_photos',
    'bo_edge_claim_customer_request',
    'bo_force_service_request_ownership',
    'bo_record_service_request_payment',
    'bo_convert_quotation',
    'bo_save_document',
    'bo_save_document_priced',
    'bo_create_job',
    'bo_update_job_status',
    'bo_invoice_quotation_job_link',
    'bo_keep_approved_quotation_lifecycle',
    'bo_check_quotation_job',
    'bo_link_invoice_to_new_quotation_job',
    'bo_snapshot_document_revision',
    'bo_copy_quotation_price_inputs'
  )
order by 1;
```

New document indexes, columns and security settings:

```sql
select
  to_regclass('public.bo_jobs_quotation_unique') as jobs_quote_unique,
  to_regclass('public.bo_invoices_quotation_unique') as invoices_quote_unique;

select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'document_items'
      and column_name in ('original_unit_price', 'discount_rate', 'discount_amount'))
    or (table_name in ('quotations', 'invoices') and column_name = 'revision_history')
  )
order by table_name, column_name;

select
  p.oid::regprocedure as signature,
  p.prosecdef,
  p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'bo_save_document_priced';
```

Policies on customer-facing and storage tables:

```sql
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname in ('public', 'storage')
  and tablename in (
    'service_requests',
    'request_messages',
    'electrician_locations',
    'objects',
    'customers',
    'jobs',
    'quotations',
    'invoices',
    'payment_history',
    'document_items'
  )
order by schemaname, tablename, policyname;
```

Direct-write grants (must all be false for client roles except intended admin
columns):

```sql
select
  has_table_privilege('anon', 'public.service_requests', 'INSERT') as anon_insert,
  has_table_privilege('authenticated', 'public.service_requests', 'INSERT') as auth_insert,
  has_table_privilege('anon', 'public.service_requests', 'DELETE') as anon_delete,
  has_table_privilege('authenticated', 'public.service_requests', 'DELETE') as auth_delete,
  has_column_privilege('anon', 'public.service_requests', 'photo_paths', 'UPDATE') as anon_photo_update,
  has_column_privilege('authenticated', 'public.service_requests', 'photo_paths', 'UPDATE') as auth_photo_update,
  has_table_privilege('anon', 'public.request_messages', 'INSERT') as anon_message_insert,
  has_table_privilege('anon', 'public.electrician_locations', 'INSERT') as anon_location_insert,
  has_table_privilege('anon', 'storage.objects', 'INSERT') as anon_storage_insert,
  has_table_privilege('authenticated', 'storage.objects', 'INSERT') as auth_storage_insert;
```

Triggers and ownership/document functions:

```sql
select t.tgname, c.relname, t.tgenabled, pg_get_triggerdef(t.oid)
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and not t.tgisinternal
  and c.relname in (
    'service_requests', 'customers', 'quotations', 'invoices', 'jobs',
    'document_items'
  )
order by c.relname, t.tgname;
```

Schema and table privileges:

```sql
select nspname, has_schema_privilege('anon', oid, 'USAGE') as anon_usage,
       has_schema_privilege('authenticated', oid, 'USAGE') as auth_usage
from pg_namespace
where nspname in ('private', 'storage', 'auth');
```

Private Edge tables (should exist with RLS enabled and no client grants):

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'private'
order by tablename;
```

## 6. Local reproducible verification

Local validation used a fresh isolated PostgreSQL 19 cluster on a temporary port
(`127.0.0.1:55434`, database `bo_payment_operation_20261221`) with Supabase-compatible
`auth`/`storage` stubs and hosted-Supabase default privileges. The local server
was stopped afterward; the existing `bo_local_harness` on
`127.0.0.1:55432` was not reset or modified. No Supabase or remote host was
contacted.

Commands (the harness defaults reset `bo_local_harness`; override the target to
use a fresh isolated database):

```powershell
$env:Path = 'C:\Program Files\PostgreSQL\19\bin;' + $env:Path
$env:BO_LOCAL_PG_PORT = '55434'
$env:BO_LOCAL_PG_DATABASE = 'bo_payment_operation_20261221'
node scripts/local-db-harness.mjs
```

The harness:

1. Creates/resets the isolated `bo_payment_operation_20261221` database and Supabase
   stubs.
2. Applies the 29 standard migrations in dependency order. The harness tests
   the six-argument compatibility wrapper after the bridge migration, then
   explicitly loads the release-gated draft in a separate retirement phase.
3. Runs all Customer-App SQL suites in `scripts/sql-tests/`:
   - `00-helpers.sql` - assertion helpers.
   - `01-catalog-postflight.sql` - catalog/privilege/policy/function/trigger postflight.
   - `02-rls-direct-write.sql` - anon/authenticated/admin/service-role RLS and direct-write denials, token-scoped reads, storage restrictions.
   - `03-ownership-trigger.sql` - authenticated/anonymous/unconfirmed/missing-email/service-role ownership and customer-sync behavior.
   - `04-claim-and-portal.sql` - Edge and authenticated claim RPCs, cross-account guards, exact email matching, portal isolation.
   - `05-admin-operations.sql` - admin document save, job creation/status updates, payment recording/overpayment guards, quotation conversion (including legacy `sent` compatibility).
   - `06-edge-primitives.sql` - proxy nonce replay protection, rate limits, photo append validation/limits, storage bucket configuration.
   - `07-business-structure.sql` - business table/primary-key/catalog checks for the fresh installation.
4. Runs real concurrency checks on separate PostgreSQL connections:
   - simultaneous claims on one request serialize via `FOR UPDATE`; the second account is rejected;
   - simultaneous payments cannot overpay;
   - simultaneous photo appends respect the five-photo cap.

Power-Pilot SQL suites were run separately against the same fresh database
(`bo_payment_operation_20261221`) as an authorized application session and roll back
their fixtures:

- `tests/document-priced-workflow.sql` - priced quotation/invoice create and
  edit, discounts/tax/totals, line input metadata, revision snapshots, customer
  reassignment rejection, validation errors, status guards, legacy save
  compatibility, conversion pricing copy, approved lifecycle preservation,
  duplicate invoice/job prevention, and RPC security/privileges.
- `tests/document-workflow.sql` - document save/edit/approval/conversion,
  copied items, retry prevention and pre-existing job linkage.
- `tests/document-integrity.sql` - unique invoice quotation index, job link and
  nullable customer-deletion behavior.
- `tests/quotation-lifecycle.sql` - approved lifecycle preservation, invoice/job
  link order, duplicate rejection, legacy `sent` conversion compatibility and
  historical converted quotation immutability.

Recorded results:

- All 29 standard migrations applied successfully in dependency order, plus a
  separately loaded release-gated retirement draft. The harness tests the
  bridge wrapper before loading the retirement draft.
- All 8 Customer-App SQL suites (`00` through `07`) passed.
- All 4 real concurrency checks passed.
- All 7 Power-Pilot SQL suites passed, including old-client compatibility,
  operation idempotency, and post-retirement catalog checks.
- The payment bridge migration reapplied idempotently; retirement then removed
  the legacy RPC in the final rehearsal state.
- Customer-App: `npm test` 72/72 passing; `npm run lint` 0 errors and 6
  existing warnings; `npm run build` passed; `npx --yes deno check
  supabase/functions/bo-api/index.ts` passed; harness syntax check passed.
- Power-Pilot: `npm test` 19/19 passing; `npm run typecheck` passed;
  `npm run lint` 0 errors and 2 existing warnings; `npm run build` passed.

Static/application checks:

```powershell
# Customer-App
npm test
npm run lint
npm run build
npx --yes deno check supabase/functions/bo-api/index.ts

# Power-Pilot
npm test
npm run typecheck
npm run lint
npm run build
```

This local harness is real PostgreSQL runtime testing, not a substitute for
Supabase-hosted runtime checks of Auth, Storage API, PostgREST, and Edge
Functions, nor for Worker/Turnstile/CORS smoke tests. Those hosted checks remain
part of staging validation and the production smoke tests.

### 6.1 Verification status

- **Verified locally:** the 29-standard-migration fresh isolated PostgreSQL
  rehearsal plus a separately loaded retirement draft,
  Customer-App SQL suites `00`-`07`, 4 concurrency checks, six Power-Pilot SQL
  suites, bridge migration reapply, and old-client wrapper coverage before
  retirement. Application test/lint/build/typecheck and Deno checks are local.
- **Verified on staging:** none. Read-only inspection only established that
  staging is schema-divergent and not an approved rehearsal target (Section 3).
  No staging migrations or hosted runtime tests were performed.
- **Verified on production:** read-only identification of remote migration
  `20261218184425` as `revoke_elevated_public_table_privileges` and earlier
  migration-history checks. No production DDL, deployment, backup/restore
  evidence, or hosted runtime verification was performed.
- **Not yet verified:** approved staging rehearsal target and hosted runtime
  behavior; production effective catalog equivalence and historical data
  checks; backup availability and tested restoration; production migration
  application and deployment approval; hosted Auth/Storage/PostgREST/Edge/
  Worker/Turnstile/CORS smoke tests; Power-Pilot priced-save and revision-preview
  behavior in a hosted browser runtime.
