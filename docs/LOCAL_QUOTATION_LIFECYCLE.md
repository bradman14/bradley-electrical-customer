# Local quotation lifecycle setup

The fresh local rehearsal used an isolated PostgreSQL 19 cluster on
`127.0.0.1:55434`, database `bo_payment_operation_20261221`. The local server
was stopped after verification. The existing
`bo_local_harness` database on `127.0.0.1:55432` was not reset or modified. The
harness is built by applying SQL directly and has no
`supabase_migrations.schema_migrations` table. Do not replay the entire migration
directory against an existing harness.

## Procedure

Use PostgreSQL 19 `psql` with
`-X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 55434 -U postgres -d bo_payment_operation_20261221`
(or the equivalent configured isolated target). Confirm `current_database()`,
`inet_server_addr()` and `inet_server_port()` first. Confirm the objects below
are absent and that non-null invoice/job quotation IDs have no duplicates before
applying the new migrations to a populated local database.

Apply these migrations in order:

1. `C:\Users\JOAN\bo-power-pilot\supabase\migrations\20261221120000_invoice_quotation_integrity.sql`
2. `C:\Users\JOAN\bo-power-pilot\supabase\migrations\20261221130000_quotation_downstream_lifecycle.sql`
3. `C:\Users\JOAN\bo-power-pilot\supabase\migrations\20261221140000_document_pricing_history.sql`

Each migration is transactional and checks its prerequisites. The first two add
business constraints/triggers without updating existing rows. The third adds
nullable pricing columns and empty revision arrays for existing documents, plus
snapshot/conversion triggers and the `bo_save_document_priced` RPC.

Verify after applying:

- Index `bo_invoices_quotation_unique` (plus existing
  `bo_jobs_quotation_unique`).
- Triggers: `bo_invoice_quotation_job_link`,
  `bo_keep_approved_quotation_lifecycle`, `bo_check_quotation_job`,
  `bo_link_invoice_to_new_quotation_job`, `bo_snapshot_quotation_revision`,
  `bo_snapshot_invoice_revision`, `bo_copy_quotation_price_inputs`.
- Functions: `bo_invoice_quotation_job_link()`,
  `bo_keep_approved_quotation_lifecycle()`, `bo_check_quotation_job()`,
  `bo_link_invoice_to_new_quotation_job()`, `bo_snapshot_document_revision()`,
  `bo_save_document_priced(text,uuid,uuid,numeric,date,date,text,jsonb,numeric)`,
  and `bo_copy_quotation_price_inputs()`.
- Columns: `document_items.original_unit_price`,
  `document_items.discount_rate`, `document_items.discount_amount`,
  `quotations.revision_history`, `invoices.revision_history`.
- `bo_save_document_priced` is `SECURITY INVOKER` with `search_path = ''`,
  executable by `authenticated`, not executable by `anon`/`public`.

The local harness has no migration ledger to update.

## Reversal (local disposable database only)

Stop local application writes first. Confirm these objects were introduced by
the procedure above. In one local transaction, drop the triggers, then their
functions, then the added columns and index. Do not use `CASCADE`. Do not use
this as a production rollback procedure; production migrations are forward-only
and changes there require a reviewed forward corrective migration or approved
restore.

```sql
begin;
drop trigger bo_snapshot_quotation_revision on public.quotations;
drop trigger bo_snapshot_invoice_revision on public.invoices;
drop trigger bo_copy_quotation_price_inputs on public.document_items;
drop trigger bo_keep_approved_quotation_lifecycle on public.quotations;
drop trigger bo_link_invoice_to_new_quotation_job on public.jobs;
drop trigger bo_check_quotation_job on public.jobs;
drop trigger bo_invoice_quotation_job_link on public.invoices;
drop function public.bo_save_document_priced(text,uuid,uuid,numeric,date,date,text,jsonb,numeric);
drop function public.bo_snapshot_document_revision();
drop function public.bo_copy_quotation_price_inputs();
drop function public.bo_link_invoice_to_new_quotation_job();
drop function public.bo_check_quotation_job();
drop function public.bo_keep_approved_quotation_lifecycle();
drop function public.bo_invoice_quotation_job_link();
alter table public.document_items
  drop column original_unit_price,
  drop column discount_rate,
  drop column discount_amount;
alter table public.quotations drop column revision_history;
alter table public.invoices drop column revision_history;
drop index public.bo_invoices_quotation_unique;
commit;
```

This reverses the schema additions only. It also discards revision snapshots in
the local database. It does not undo documents created during subsequent
application testing. Remove disposable records only through an approved local
procedure.

## Application prerequisites

The PostgreSQL harness alone does not provide Supabase Auth, PostgREST or a
local application session. The owner must provide an isolated local application
stack and legitimate local administrator and customer sessions. Keep
application configuration pointed exclusively at that stack. Never substitute
hosted credentials or override identity checks.

## Current local state

The migrations above were applied in dependency order in the fresh isolated
29-standard-migration rehearsal plus the separately loaded retirement draft
(`bo_payment_operation_20261221`, port `55434`). All Customer-App SQL suites
`00`-`07`, all 4 concurrency checks, all 7 Power-Pilot SQL suites
(`document-priced-workflow.sql`,
`document-workflow.sql`, `document-integrity.sql`, `quotation-lifecycle.sql`,
`payment-legacy-compatibility.sql`, `payment-operation-idempotency.sql`,
`payment-retirement.sql`),
idempotent bridge reapply, and staged legacy RPC retirement passed. The
local server was stopped. The existing `bo_local_harness` on port `55432` was not reset or
modified; do not assume these migrations were applied there.

The approved lifecycle behavior is:

- Approved quotations remain `approved` after conversion.
- Legacy `draft`/`sent` conversions retain `converted`.
- Historical converted quotations remain unchanged and cannot receive new
  linked invoices/jobs.
- Existing linked invoices/jobs may use `draft`, `sent`, or `approved`
  quotations; `converted` and `rejected` quotations are rejected.
- Duplicate invoice/job conversion is prevented by the existing RPC checks plus
  the unique quotation indexes.

## Stack availability check

Docker Desktop and the Docker CLI were not found in the standard installation
paths or on PATH. No Docker Desktop backend process was visible in the host
process view. The Supabase CLI was not found on PATH or in the checked project
and temporary locations. Customer-App contains `supabase/config.toml`;
Power-Pilot contains migrations without a separate Supabase configuration file.

No local Supabase services were started. A separate local Supabase environment
is the recommended boundary for hosted-runtime application testing because the
PostgreSQL harness does not provide the application APIs or a migration ledger.
Establish its baseline from the documented dependency-ordered 28-migration
sequence, then incorporate the three document migrations after their
prerequisites. Do not replay the entire migration directory against the
existing harness or mark hosted migration history.

Before launching either application, the owner must establish a local stack,
confirm its endpoints and provide legitimate local test sessions. Keep hosted
configuration and credentials separate. No hosted settings were changed.
