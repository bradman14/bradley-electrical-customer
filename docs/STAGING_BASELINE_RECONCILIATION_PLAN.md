# Controlled Staging Baseline Reconciliation Plan

**Status: plan only. Staging is not declared ready.** This plan is based on local repository artifacts and the read-only staging catalog notes in `MIGRATION_RECONCILIATION.md` and `staging-migration-history-reconciliation.json`. Those notes describe a prior capture (2026-12-21); they are not a current catalog snapshot. No hosted project was accessed for this plan.

The release must start from a fresh, approved read-only catalog/data/storage baseline. The 28 staging migration-history rows are not used as the schema baseline and must not be replayed or represented as verified mappings.

## 1. Target contracts

### Customer-App

- Public booking, message, and photo writes go through the validated `bo-api` Edge path. The Edge layer verifies the session/Turnstile requirements, limits requests, and uses service-role database calls. Anonymous and authenticated clients do not receive broad direct write privileges to customer request tables or Storage.
- Request ownership is derived from a confirmed Auth identity. A booking created through a verified service-role Edge request may preserve the verified user ID; direct anon/authenticated inserts cannot set ownership fields. The stored email comes from `auth.users`, not a client-supplied email.
- A customer can read only their own linked requests. Existing request claims require the request's private token, a confirmed email, row locking, and rejection when either the request or linked customer belongs to another account.
- The `service-photos` bucket remains private. Photo append is server-mediated and bounded; object reads are limited to the authorized customer token and administrator contract. Customer delete and unrestricted request insert/update paths are absent.
- Edge rate-limit and nonce tables/functions remain private to client roles and callable only through their intended server-side contract.

### Power Pilot

- Authenticated administrator actions remain scoped to the designated admin identity and narrow table/column/RPC grants. RLS and function grants agree; `SECURITY DEFINER` routines have fixed search paths and explicit execute grants.
- Service requests link to customers with a nullable `customer_id`; customer records can link to Auth with nullable `auth_user_id`; jobs can link to quotations with nullable `quotation_id`. Existing rows are preserved. Referential integrity is validated after orphan and customer-consistency checks.
- Payment writes use the operation-aware seven-argument RPC and an operation UUID stable across retries. The operation ledger, uniqueness rule, and three validation/immutability triggers enforce one payment per operation. Preserve a six-argument compatibility wrapper only if needed by older clients; it must delegate to the ledger-backed RPC. Because that wrapper generates a fresh UUID, it cannot make old-client retries idempotent.
- Quotation/invoice writes use atomic save RPCs. Priced saves retain original unit prices, discount inputs, calculated amounts, and document revision history. Quotation conversion carries line items/pricing to invoice/job and enforces unique downstream links, customer consistency, and lifecycle rules.
- Existing quotation/invoice/job/payment history is preserved; missing historical pricing inputs are not invented.

### Reviewed prerequisites and staging applicability

| Local prerequisite | Implementation reviewed | Captured staging evidence | Release treatment |
| --- | --- | --- | --- |
| Admin request contract hardening | `bo-power-pilot/supabase/migrations/20261217190000_admin_request_contract_hardening.sql`: admin request policies/grants; request, message, location and notification triggers; Storage read policy; related job/request behavior. | An admin Storage read policy and core request/admin tables were present, but policy body, grants, trigger bindings and function definitions were not fully captured. | Compare every changed policy/grant/routine first. Apply only the reviewed final administrator contract; the policy name alone is not evidence of equivalence. |
| Customer portal and booking integrity | `bo-power-pilot/supabase/migrations/20261218090000_customer_portal_and_booking_integrity.sql`: customer/Auth/request/job links, ownership trigger, owner SELECT, customer claim/portal RPCs, hardened payment/quotation RPCs, and grants. | Required portal/claim/ownership functions and the three linkage columns were recorded missing. | Required prerequisite after admin schema. Resolve identity/link exceptions first. Account for grants this migration restores before Customer-App closes direct writes. |
| Atomic document save | `bo-power-pilot/supabase/migrations/20261205150000_atomic_document_save.sql`: `bo_save_document(text,uuid,uuid,numeric,date,date,text,jsonb)` creates/edits quotations and invoices with transactional line replacement and server-calculated totals. | The function was present by signature; its body, security mode, search path and grants were not fingerprinted. | Keep as a prerequisite only after exact signature/body/privilege comparison. Do not replay the original migration just because the function exists. |
| Quotation conversion | `bo-power-pilot/supabase/migrations/20261207213428_atomic_quote_conversion.sql`: `bo_convert_quotation(uuid,text)` creates an invoice or job and updates quotation lifecycle. The history includes a filename rename; that proves local provenance, not staging equivalence. | Function was present by signature; conversion body, uniqueness constraints, customer checks and grants were not fully captured. | Preserve/reconcile only after comparing function body and downstream constraints. The later document lifecycle candidate adds stronger link/customer/status rules and must be reviewed as a replacement contract. |

## 2. Baseline classification from the captured staging catalog

“Present” below means the named object or behavior was observed in the previous read-only catalog capture. It does not mean the definition was proved equal to local SQL. Reconfirm every item before release.

### Already present and verified at object-presence level

- Core `service_requests`, `customers`, `jobs`, `quotations`, `invoices`, `document_items`, and `payment_history` tables were observed.
- The `service-photos` bucket and some private/Storage configuration were observed.
- A customer reference/access-token default was observed.
- Document save and quotation conversion RPC signatures were observed.
- A payment operation ledger, operation-ID uniqueness protection, three payment triggers, and six- and seven-argument payment RPCs were observed.
- RLS was enabled on the observed request table.

These are presence checks only. The captured evidence does not fingerprint every column, policy expression, grant, index, trigger binding, function body, function security mode, or Storage policy. No migration version is “verified applied” by these observations.

### Missing and safe to add, after the stated preflight

- Nullable linkage fields `service_requests.customer_id`, `customers.auth_user_id`, and `jobs.quotation_id` where absent.
- Nullable document line inputs `original_unit_price`, `discount_rate`, and `discount_amount`, and non-null array-valued `revision_history` on quotations/invoices with an empty-array default for existing rows.
- Missing indexes and foreign keys for those links, but only after duplicate, orphan, and mismatch queries return clean results. Use NOT VALID then VALIDATE for foreign keys where supported by the reviewed SQL; do not delete or silently reassign rows to make validation pass.
- The missing portal/claim RPCs and a service-role-only Edge claim RPC, if the fresh catalog confirms absence and the function definitions/grants are approved.
- Missing document integrity/pricing triggers, constraints, and priced-save behavior after the base RPC signatures and data checks pass.

Nullable additions with no backfill are low-risk schema additions, not automatic approval. Adding constraints, changing write grants, and enabling new access paths have separate gates below.

### Present but requiring correction

- The six-argument payment overload did not match the ledger contract: it did not provide the operation ID required by the staging validation triggers. Reconcile the complete payment function/ledger/trigger/grant set against the approved seven-argument contract. Do not just replace the wrapper unless the seven-argument body and all three enabled trigger bindings have been fingerprinted.
- Token-authorized request INSERT/DELETE policies were observed. The request DELETE grant was not observed for anon/authenticated, but the stale DELETE policy must still be removed. The final direct-write posture must also remove direct customer INSERT/UPDATE/DELETE paths as appropriate, while retaining the narrow administrator and owner read/write contract.
- An administrator Storage read policy existed, but its exact predicate and policy name were not established. Compare and reconcile the full Storage policy set, not only the presence of an admin policy.
- Existing request/customer/job/document policies and grants are incomplete as evidence. Compare effective privileges, including column grants and default privileges, before correcting them.

### Unresolved and requiring hosted evidence

- Exact effective definitions for every payment RPC, ledger constraint/index, trigger binding, request ownership trigger, portal RPC, policy, grant, function search path/security mode, Storage policy, and Edge primitive.
- Whether the three linkage columns, document pricing fields, revision columns, indexes, or constraints already exist under different names or definitions.
- Orphan `service_requests.customer_id`, orphan/mismatched `jobs.quotation_id`, duplicate invoice/job per quotation, invoice/quotation customer mismatch, job/quotation customer mismatch, and invalid document pricing/revision data.
- Customer identity and historical ownership exceptions. Do not backfill email- or phone-based ownership from assumptions.
- Exact Storage bucket privacy, object count/keys, upload/read/delete behavior, and whether any local policy correction would strand existing objects.
- Current migration-history contents and whether an approved release method can execute only the explicit allowlisted reconciliation files.
- Current staging/production separation, application/Edge versions, backup/PITR availability, and successful restore evidence.

## 3. Required read-only preflight package

A release owner should capture a timestamped, access-controlled baseline from staging immediately before the release window. Use read-only catalog queries and record results without customer secrets:

1. Project ref, database version, environment identity, migration history rows, deployed `bo-api`/application versions, and a positive confirmation that production is not the target.
2. Table/column/type/null/default inventory; primary, unique, check, and foreign-key constraints including validation state; indexes and definitions.
3. `pg_policies` for all affected public tables and `storage.objects`; table/column/sequence/function grants for `PUBLIC`, `anon`, `authenticated`, and `service_role`; default privileges.
4. Full routine signatures, `pg_get_functiondef`, `prosecdef`, `proconfig`, ownership, execute grants, trigger definitions/bindings/enabled state, and relevant sequence state.
5. Read-only data exception queries: missing/orphan links; duplicate quotation links; customer mismatches; invalid pricing/revision values; operation IDs with duplicate ledger/payment references; ledger states without matching payment rows and vice versa. Store counts and exception IDs in restricted evidence, not this plan.
6. Storage bucket metadata/policies and an inventory of object keys and associations; record a secure checksum/count snapshot where available.
7. Current backup/PITR inventory, restore target, restore-test evidence, RPO/RTO, release owner, and recovery owner.

Compare this baseline to the target contracts above. Produce an operation-by-operation diff and SQL review. If a precondition fails, stop that operation and resolve the data/catalog exception under a separately approved remediation. Do not guess at the intent of a staging object from its name.

## 4. Forward-only operation sequence

This is a dependency order for a future approved release, not an instruction to run the current files unchanged. Every migration file listed below must first be compared to the fresh staging fingerprint. If the file would overwrite correct staging behavior, prepare a reviewed new reconciliation migration that changes only the proven gap. Do not edit/replay historical unknown SQL.

### Gate 0 — target, baseline, recovery

**Preconditions:** written staging target approval; isolation confirmed; fresh catalog and data report completed; change window and owners named; tested restore path and Storage recovery confirmed; app versions frozen or coordinated.

**Operation:** none. Sign off the baseline/diff, expected DDL, data effects, affected workflows, and exact migration allowlist. If backup/PITR cannot meet the agreed recovery requirement, do not begin.

**Postflight:** archived baseline hash/reference, approval reference, restore evidence, and release bundle checksum.

### Gate 1 — Power Pilot administrator baseline

**Candidate:** `bo-power-pilot/supabase/migrations/20261217190000_admin_request_contract_hardening.sql`.

**Purpose:** the admin request policies/grants, booking/message/location and related triggers, and admin Storage read contract. It also adds/uses request linkage pieces. This is a broad contract migration and must not be treated as harmless just because statements are idempotent.

**Preconditions:** all admin tables/sequences and referenced request/message/location columns exist; policy/grant snapshot reviewed; every `DROP/CREATE POLICY`, function replacement, trigger replacement, and grant change has an explicit diff; no customer workflow depends on a privilege this migration removes or restores.

**Postflight:** administrator can perform the intended request/message/location actions; non-admin roles cannot exercise administrator operations; policy/grant/function/trigger/storage fingerprints match the signed target. Existing rows and Storage objects remain unchanged.

### Gate 2 — Power Pilot portal and booking integrity

**Candidate:** `.../20261218090000_customer_portal_and_booking_integrity.sql`.

**Purpose:** canonical claim/portal RPCs, customer/request/job linkage, ownership trigger, owner-read policy, supporting indexes, and hardened payment/quotation functions. It also restores several grants for the administrator UI and booking flows; Customer-App direct-write hardening must follow it.

**Preconditions:** Gate 1; all prerequisite tables, sequences, and columns exist; identity and link exceptions are resolved; expected policy/grant transitions approved; no conflicting portal routine definition remains unreviewed.

**Postflight:** expected RPCs exist with reviewed `SECURITY DEFINER`/fixed-search-path definitions and exact execute grants; owner SELECT is `auth.uid()`-scoped; trigger derives ownership from confirmed Auth data; cross-account claims reject; no new client write path exceeds the approved intermediate contract.

### Gate 3 — linkage/schema and payment bridge

**Candidate:** `bo-power-pilot/supabase/migrations/20261218185659_reconcile_staging_schema_payment.sql`.

**Purpose:** add missing nullable service/customer/job/document linkage and pricing/revision fields, validate FKs, restore narrow admin request update grants/policies, and make the six-argument payment RPC delegate to the operation-aware overload.

**Preconditions:** Gates 1–2; table/routine/trigger inventory matches all guards; no orphan or cross-customer job/quotation rows; pricing/revision checks pass; ledger triggers are enabled and bound to the reviewed functions; operation-aware seven-argument RPC body already matches the required contract. Resolve failures before execution.

**Postflight:** intended columns, validated FKs and indexes exist; no business-row count/data drift; payment overloads and grants match the reviewed fingerprint; ledger, payment rows, and trigger bindings are unchanged except for the approved function definition/grants.

### Gate 4 — canonical payment operation idempotency

**Candidate:** `bo-power-pilot/supabase/migrations/20261221150000_payment_operation_idempotency.sql`, or a new targeted reconciliation if staging definitions differ.

**Purpose:** align operation UUID reservation, ledger state, uniqueness, immutability/validation triggers, seven-argument RPC and legacy wrapper as one contract.

**Preconditions:** Gate 3; full ledger/payment consistency report has no unresolved state; local candidate has been reviewed against the fresh hosted definitions and data; updated Power Pilot caller can supply the same operation UUID on retry. Do not use a migration that rewrites/reclassifies historical payment rows without a separate data plan.

**Postflight:** one operation UUID cannot record two payments; retry with the same UUID returns/recognizes the same operation; conflicting reuse is rejected; legacy wrapper behavior is documented; grants/security/search paths and all three trigger bindings match the fingerprint. Confirm exact amounts/statuses and no unexpected payment rows.

### Gate 5 — Customer-App Edge prerequisites and direct-write closure

**Candidates:** `customer/supabase/migrations/20261218190000_production_edge_api_prerequisites.sql`, then `20261220190000_reconcile_direct_write_security.sql`.

**Purpose:** Edge nonce/rate limiting and photo append contract, followed by removal of direct customer writes and stale public privileges while retaining intended admin/portal/owner behavior.

**Preconditions:** Gates 1–3; portal RPCs and security modes match the prerequisite assertions; private schema/table state is understood; `bo-api` deployed contract is pinned; grants and policies have a signed before/after matrix. Do not assume a policy is effective or ineffective based only on a missing table grant.

**Postflight:** private primitives are inaccessible to anon/authenticated; intended server role can call them; customer direct-write attempts are denied; admin actions and token/owner reads still work; Storage write is Edge-mediated; no old token DELETE policy or customer DELETE grant remains.

### Gate 6 — Customer-App service-role ownership and claim reconciliation

**Candidate:** `customer/supabase/migrations/20261222110000_reconcile_staging_booking_security.sql`.

**Purpose:** replace the ownership trigger with a service-role-aware version; add service-role-only atomic Edge claim; tighten authenticated claim against cross-account customer links; remove token DELETE policy/grant; restore the authenticated owner read policy.

**Preconditions:** Gates 1–5; existing trigger/function and claim dependencies match; `auth.users` verified-email lookup works; Edge application sends verified user ID/token only after session verification; exact service-role grant path and client-role denial are approved.

**Supersession:** this file contains the ownership and claim behavior of the older `20261220200000` and `20261220300000` implementations with the service-role path included. Do not apply those older files first merely to satisfy their migration ordering if the release allowlist can execute this reviewed final reconciliation directly. Do not mark the older files applied unless their SQL was actually run. If tooling cannot exclude them, stop and design an approved release bundle; do not use an unrestricted push.

**Postflight:** trigger is enabled on the correct table/event and body matches the reviewed definition; verified service-role booking retains only confirmed ownership; direct anon/authenticated claims cannot supply ownership; edge claim is executable only by `service_role`; authenticated claim is owner-only and cross-account guarded; request DELETE policy/grants are absent; owner SELECT is scoped; no row changes occurred outside synthetic approved tests.

### Gate 7 — Power Pilot document integrity, lifecycle, and pricing

**Candidate:** `bo-power-pilot/supabase/migrations/20261222120000_reconcile_document_lifecycle.sql`.

**Purpose:** unique invoice-per-quotation index, invoice/job quotation integrity triggers, approved-quotation lifecycle behavior, line price inputs/revision history and priced-save/price-copy contract. It requires the existing base `bo_save_document` and `bo_convert_quotation` signatures.

**Preconditions:** Gates 1–3; base save/convert definitions captured and compared; no duplicate invoice/job quotation links; all customer mismatch and invalid pricing/revision queries clear; local candidate reviewed for replace/drop-trigger operations and historical behavior.

**Postflight:** unique indexes and expected triggers are valid; quotation→invoice/job conversion copies correct items and customer/link references; approved and legacy sent/draft statuses follow the documented contract; duplicate conversion is rejected; priced save/revision snapshots work; historical document rows and totals remain stable.

### Gate 8 — coordinated application and hosted functional smoke

Database approval does not authorize an application/Edge deployment. After schema postflight and a separate approval, deploy the pinned staging Customer-App/`bo-api` and Power Pilot versions in their agreed order. Run the booking, account claim, message, photo/Storage, admin request, quotation/invoice priced-save, conversion, and payment retry workflows from `HOSTED_STAGING_REHEARSAL.md` with synthetic records.

**Postflight:** record exact app/function versions, request IDs and outcomes; verify no unexpected direct database writes or duplicate operations; check logs and health; release owner signs off or stops the rollout. Production remains outside this plan.

## 5. Migration history handling

- Do not use the 28 staging rows as permission to replay SQL, and do not edit history to make a local file appear applied.
- Do not run unrestricted `supabase db push` from either existing repository: the local migration directories contain files that staging may not have run, and several old files are bootstrap or superseded implementations.
- Before release, identify a supported, reviewed mechanism that applies only the signed allowlist of new reconciliation scripts. If the CLI cannot restrict application to that allowlist, stop; create a separate release bundle/worktree with only the approved new scripts and an explicit manifest of checksums/dependencies. Preserve both repositories' working files.
- Give each newly authored, reviewed reconciliation migration a new unique timestamp/version. Preserve the SQL checksum and executed output in release evidence. Keep old unresolved staging rows intact.
- A new history row may be recorded only for an exact new reconciliation script that was actually executed successfully and passed its postflight. If the approved execution channel does not create the row, use a separately reviewed, version-specific history-recording procedure for that exact script only. Never mark the 28 unknown entries, or skipped older local migrations, as applied.
- If a migration partially fails, stop and inspect transaction outcome/catalog state before retry. Never infer completion from a history row alone.

## 6. Database and Storage recovery

### Before change

- Require a database backup/snapshot with timestamp, scope, retention, access owner, restore target, and confirmed RPO/RTO. Confirm whether PITR is available and where its boundary is.
- Test restoration of the backup to an isolated target before the change window. Record outcome and recovery time. A listed backup without a successful restore is insufficient.
- Confirm backup coverage for schema, data, routines, policies, grants, and Auth-linked records. Verify Storage object contents separately; database metadata alone is not a substitute for object recovery. Record bucket inventory, object count/keys, and tested restore/read behavior without putting private object data in release notes.
- Take a final pre-change catalog and data fingerprint immediately before execution.

### Failure and rollback

- Migrations should be transaction-scoped where the SQL permits it. A failed transaction must be confirmed rolled back before a corrected attempt.
- Stop the sequence on any failed precondition, unexpected row count, policy/grant mismatch, duplicate, orphan, routine signature drift, or failed assertion. Preserve logs and before/after fingerprints.
- Prefer a reviewed forward correction for committed schema changes. Do not run destructive down SQL against customer/payment/document history.
- Application rollback is allowed only to a pinned version compatible with the new schema and RPC behavior. Keep compatibility overloads until caller usage is proven absent and retirement has separate approval.
- Restore a database or Storage snapshot only under explicit recovery approval, after identifying the restore point and the data created after it. State expected data loss, pause writes, restore DB and Storage consistently, then re-run integrity and workflow checks. A whole-project restore may remove bookings, messages, documents, or payments written after the snapshot.

## 7. Separate approvals

Obtain separate recorded approval for each of these:

1. **Target and baseline approval:** use of the named staging project, catalog inspection scope, production isolation, and approved release window.
2. **Backup/recovery approval:** backup/PITR evidence, tested restoration, Storage object recovery, RPO/RTO, and recovery owner.
3. **Database DDL/security approval:** the exact script checksums and allowlist, particularly policy/grant revocations, `SECURITY DEFINER` replacements, trigger changes, constraints, and function execute privileges.
4. **Data remediation approval:** any backfill, customer-account linking, orphan repair, duplicate resolution, payment ledger repair, or deletion. None is authorized by this plan.
5. **Migration-history approval:** recording each newly executed reconciliation version only after success; no legacy/unknown history repair.
6. **Application/Edge approval:** staging deploy versions, secret/config changes, traffic/cutover and functional smoke window.
7. **Recovery approval:** any database/Storage restore or operation that discards post-snapshot data.
8. **Production approval:** wholly separate. This staging plan gives no production authorization.

## 8. Exit record

The release owner may close the staging reconciliation only after every gate has recorded its preflight, exact SQL checksum/version, executor/time, postflight fingerprint, data-drift result, hosted workflow evidence, unresolved exceptions, and approval reference. Any unresolved hosted-evidence item remains a blocker. This plan alone does not establish readiness.
