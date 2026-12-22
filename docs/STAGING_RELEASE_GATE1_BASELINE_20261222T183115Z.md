# Staging Release Gate 1 — Fresh Baseline and Blockers

**Captured:** 2026-12-22 18:31 UTC  
**Project confirmed:** Supabase `bo-electrical-staging`, ref `lmvxwdienyzdkrghoumd`, status `ACTIVE_HEALTHY`, region `eu-west-1`, PostgreSQL `17.12.0.002` / server 17.12.  
**Scope:** read-only Supabase catalog/metadata calls, read-only Cloudflare API calls, and local configuration/tool availability checks. No SQL write, migration, restore, secret read, setting change, or deployment was performed.

## Gate result

| Gate | Result | Evidence |
| --- | --- | --- |
| Database recovery | **BLOCKED** | Organization plan is Free. No automatic daily backups/PITR are included; no backup IDs/timestamps or successful isolated restore evidence are exposed by the connected Supabase tools. PostgreSQL 17.12 version eligibility does not prove a backup exists. |
| Storage recovery | **BLOCKED** | `service-photos` exists and is private, but contains **0 objects**. Versioning is disabled. No separate object backup or restore rehearsal is evidenced. Cloudflare R2 is not enabled in the connected account. |
| Staging Cloudflare configuration | **BLOCKED** | No positively identified staging Worker or staging environment/bindings. No dedicated staging Wrangler config exists. Current local `wrangler.jsonc` points to production Supabase. |
| Edge Function validation | **BLOCKED** | Deployed `bo-api` is active at version 6, with `verify_jwt=false`. Deno and Supabase CLI are unavailable locally, so dependency resolution/bundling cannot run. Local route/package tests pass. Secret/config presence cannot be inspected with the available Supabase integration without dashboard access. |
| Fresh staging baseline | **BLOCKED** | Identity and catalog were inspected read-only. Schema/security gaps below need the exact allowlist, migration-history strategy, and separate hosted-write approval. Existing history still has 28 entries with unresolved provenance. |

**Staging is not safe to release.** The most urgent blockers are database recovery, unresolved history execution mechanics, customer write/ownership security, and lack of an identified staging Worker.

## 1. Database recovery

The connected Supabase organization metadata reports the **Free** plan. Current Supabase documentation says Free projects do not have automatic database backups; automatic daily backups are available on paid plans, and PITR is a paid add-on. It also states database backups exclude Storage object bytes. [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups), [Free-plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups).

- **Current automatic backup availability:** none established for this Free-plan project. No backup identifier or backup timestamp was returned by available integration tools.
- **Retention:** no daily-backup retention applies under the current Free plan; PITR is not included. No PITR recovery window or points were available.
- **PostgreSQL version:** 17.12 is not evidence of backup availability. Version eligibility and configured backup service are separate facts.
- **Restore options:** no service-provided backup is evidenced. A previously created logical dump could be restored with PostgreSQL tooling, but no such dump was found or inspected in this task. A restore from an absent/unverified backup is not a recovery option.
- **Isolated restore test:** no evidence found that one has ever succeeded. No restore was attempted.
- **Metadata limitation:** the Supabase integration exposes project, migration, table, and SQL-read tools but no list-backups/PITR-points endpoint. Therefore backup IDs/times cannot be independently enumerated here. The Free-plan status establishes that automatic daily backups/PITR are not currently included, not whether someone separately made an off-platform dump.

No paid plan/add-on was purchased or provisioned. Enabling paid recovery requires separate approval.

## 2. Storage recovery

The `storage.buckets` catalog and a count-only query confirm `service-photos`:

- Exists; `public=false` (private).
- Object inventory: **0 objects**; oldest/newest object timestamps are null.
- Maximum file size: 5 MiB. Allowed MIME types: JPEG, PNG, WebP.
- Bucket object versioning: `DISABLED`.
- Storage RLS is enabled. The only `storage.objects` policy found is administrator SELECT for `service-photos`; no anon/authenticated write policy was found. Effective SQL table grants are broad for anon/authenticated/service_role, so RLS and policy state remain critical.
- No independent object backup, source archive, or tested object restore was evidenced. Supabase database backups do not contain Storage object bytes, and the connected Cloudflare R2 API reports R2 is not enabled. [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups).

There are no current bucket objects to restore. If objects later exist, restoration requires a separate object-level backup or authoritative source copies and a tested re-upload/metadata reconciliation procedure. None is established today.

## 3. Cloudflare staging resources

Read-only Cloudflare inspection found three Workers: `bradley-electrical`, `bradley-electrical-customer`, and `bradley-electrical-new`. The API showed no routes, no Worker domains, and no bindings/settings identifying a staging Supabase endpoint. Their workers.dev subdomains are enabled, but this does not identify a staging target. No zones were returned in the account inspection.

The existing [wrangler.jsonc](../wrangler.jsonc) declares Worker `bradley-electrical` and `SUPABASE_URL=https://spnhijwecvqpjaobnsrg.supabase.co` (production). It was read only. **It must not be used for staging.** The other two Workers have no metadata proving they are staging or linked to `lmvxwdienyzdkrghoumd`.

I did not create `wrangler.staging.jsonc`: choosing a Worker name, route, account environment, or binding without verified staging identity would be a guess. Required next evidence is a release owner confirmation of the staging Worker/resource, the staging host/route, exact non-secret variables, expected origins, and compatibility settings. Then a dedicated config can be prepared locally without copying production secrets. No secret values were requested or returned.

## 4. Fresh schema and security comparison

Read-only catalog queries confirmed all seven inspected business data tables (`service_requests`, `customers`, `jobs`, `quotations`, `invoices`, `payment_history`, `bo_payment_operation_ledger`) currently contain **0 rows**. This avoids an existing-data backfill conflict for those tables at capture time, but does not authorize a migration or prove safety for other tables.

### Already present and verified

- Core Customer-App and Power Pilot tables exist; RLS is enabled on inspected business tables.
- Payment operation ledger exists with a primary key on `operation_id`, validated fingerprint/state checks, and no rows.
- Three payment validation triggers are enabled on `payment_history`: ledger enforcement before insert, ledger-recorded after insert, and immutable operation protection before update/delete.
- Seven-argument `bo_record_service_request_payment` exists as `SECURITY DEFINER`, fixed empty search path; callable by authenticated and service role, not public/anon. It validates operation identity, serializes request payment updates, checks ledger/history consistency, rejects overpayment, and performs job/request allocation.
- Six-argument payment overload exists but execute is revoked from public, anon, authenticated, and service role. It is not an available compatibility path.
- Existing request compatibility/finance-sync triggers and admin-only policies on financial/document tables are present; exact bindings are included in the catalog capture represented by this report.
- Relevant existing indexes/constraints inspected are valid; inspected constraints are validated. Some duplicate indexes exist: two unique reference indexes and two unique access-token indexes on `service_requests`.
- `service-photos` is private and empty, as detailed above.

### Missing from the current schema

- `service_requests.customer_id`, `customers.auth_user_id`, and `jobs.quotation_id` relationships.
- `quotations.job_id` and `job_converted_at`.
- `document_items.original_unit_price`, `discount_rate`, and `discount_amount`.
- `quotations.revision_history` and `invoices.revision_history`.
- Durable job status history table/trigger.
- Customer portal and claim RPCs: no matching public claim/portal RPCs were found.
- Quote/job link and invoice/job synchronization, quote approval propagation, invoice payment synchronization, and document revision snapshot triggers.
- Unique per-quotation invoice and per-job quotation relationship protections.

### Present but requiring correction

- `service_requests` still has token-based INSERT and DELETE policies. Authenticated has effective table SELECT and DELETE; the token DELETE policy permits that path. These conflict with the reviewed Edge-mediated direct-write target.
- `service_requests` has a token SELECT policy plus a duplicate anon SELECT policy. Effective privileges and column grants differ by role and must be reduced/reviewed as a complete matrix.
- Default ACLs for objects created by `supabase_admin` in `public` grant table CRUD, sequence privileges, and function execute to anon, authenticated, and service_role. `storage` default ACLs similarly grant broad table/sequence/function privileges. These default privileges do not prove every existing table is exposed, but they make future objects broad by default and conflict with the least-privilege target.
- Existing authenticated customer/job/document tables have broad table grants controlled by admin-only RLS policies. Preserve administrator behavior while removing excess grants and testing effective privileges.
- `bo_convert_quotation` is the older implementation: quote-to-job creates a new unlinked job (no `service_request_id`), invoice conversion does not preserve a linked job, and it marks the quote converted. The current `bo_save_document` recomputes line totals from entered unit prices, replaces line rows on edit, and has no revision/pricing-input history contract.
- Payment ledger idempotency is present, but invoice `amount_paid/status` synchronization is not; no invoice state trigger is present. `invoices.amount_paid` exists but is not tied to the current request/job payment ledger.

The current database has several already-present effects, but no migration is marked verified from those effects alone. The catalog only verifies current state.

## 5. Migration history

The Supabase migration API returned exactly 28 entries, versions `20261211080000` through `20261211080024`, then `20261216120335`, `20261218184415`, and `20261218185658`. No later 20261217/18/20/22 candidate appears in the history list.

These names and versions remain unresolved against local SQL provenance. A matching object is not proof that its source migration ran. Do not edit history, mark files applied, replay unknown SQL, or run unrestricted `supabase db push`.

## 6. Exact candidate migration allowlist

The following is the exact local candidate list for the observed gaps. It is **HOLD-only**, not executable authorization. Before any SQL write, the release owner must approve this list, validate every migration precondition against the latest catalog, and confirm a release mechanism can execute only these files without replaying the 28 unknown history entries. Stop if tool behavior would execute any other file.

| Order | Repository / migration | Observed gap it addresses | Gate condition |
|---:|---|---|---|
| 1 | Power Pilot `20261217190000_admin_request_contract_hardening.sql` | Missing admin request read/update policies/contract in current request policy set | Confirm full RPC/grant/trigger effects and preflight against the current request schema. |
| 2 | Power Pilot `20261218090000_customer_portal_and_booking_integrity.sql` | Missing portal/claim RPCs and customer/booking ownership contracts | Must precede Customer-App Edge prerequisites; confirm all required sequences/base tables. |
| 3 | Power Pilot `20261218185659_reconcile_staging_schema_payment.sql` | Missing customer/Auth/job linkage and document pricing/revision columns; constrained payment compatibility contract | Existing payment ledger trigger preflight appears satisfied; recheck all exact definitions, data checks, and grants immediately before execution. |
| 4 | Customer-App `20261218190000_production_edge_api_prerequisites.sql` | Edge nonce/rate-limit/photo-path primitives and restricted private schema | Only after order 2; it can remove obsolete rate-limit rows. Recheck exact private-table/function state and counters; do not run if it would discard unreviewed rows. |
| 5 | Customer-App `20261220190000_reconcile_direct_write_security.sql` | Remove direct booking/photo/message/location writes and token delete paths | Compare complete table/column/default grants, policies, and Storage policies; preserve admin/owner paths. |
| 6 | Customer-App `20261222110000_reconcile_staging_booking_security.sql` | Verified ownership trigger and atomic customer/request claims | Depends on orders 1–5; retains no guessed identity backfills. |
| 7 | Power Pilot `20261222120000_reconcile_document_lifecycle.sql` | Pricing inputs, revision history, document integrity/conversion behavior | Confirm all duplicate/orphan/customer-mismatch and pricing checks. |
| 8 | Power Pilot `20261222130000_sync_technician_job_availability.sql` | Technician availability synchronization | Confirm intended transition semantics and no conflicting definitions. |
| 9 | Power Pilot `20261222140000_reconcile_invoice_payment_state.sql` | Invoice/payment/job reconciliation and unique invoice-per-job protection | Confirm payment/total preflight; current relevant request/job/invoice/payment tables are empty. |
| 10 | Power Pilot `20261222150000_job_status_history.sql` | Durable job status history | Confirm administrator identity and event actor contract. |
| 11 | Power Pilot `20261222160000_link_quotations_to_existing_jobs.sql` | Quote-to-existing-job linkage through invoice and payment flow | Depends on order 7; confirm customer/job uniqueness preflight. |

Explicit exclusions: Customer-App `20261220200000_preserve_service_role_booking_ownership.sql` and `20261220300000_harden_customer_request_claim.sql` are superseded by the combined `20261222110000_reconcile_staging_booking_security.sql`; do not execute or mark them applied. Existing historical files that are not in the allowlist must not be replayed.

## 7. Edge Function validation and exact limits

- `deno`: unavailable on PATH.
- `supabase`: unavailable on PATH.
- Local static package/source parity test and required-route test: **2/2 passed**.
- Staging `bo-api`: active, version 6, gateway `verify_jwt=false`.
- Runtime dependency resolution, Deno typecheck/bundle, Supabase CLI bundle, source parity against deployed version 6, and secret-presence parity cannot be established with current local tools/integration endpoints.
- No secret values were exposed or requested.
- No Edge deployment was performed.

## Required approvals before release

1. **Recovery approval:** choose/provision an approved database recovery option and separate Storage backup route. No cost was incurred. This includes a successful isolated restore rehearsal and RPO/RTO sign-off.
2. **Hosted SQL approval:** approve exact migration allowlist and allow a migration mechanism that executes only those entries. Any data cleanup/backfill is separately reviewed; no write has occurred.
3. **Cloudflare approval/evidence:** name the correct staging Worker, host/route, account environment, and non-secret bindings. Approve the local staging config after verification; do not copy production secrets.
4. **Configuration approval:** separately approve staging Supabase secret/config and Worker secret/config changes. Check only secret names/presence and secure value parity.
5. **Edge deployment approval:** only after local Deno/Supabase validation capability is available or an accepted alternate bundle-verification procedure is approved.
6. **Staging deployment approval:** separate approvals for Edge, Cloudflare Worker, Customer-App, and Power Pilot deployment.
7. Production remains outside this gate and requires a separate release decision.

No migration, restore, paid provisioning, hosted setting/secret change, Edge deployment, Worker deployment, or production operation occurred during this inspection.
