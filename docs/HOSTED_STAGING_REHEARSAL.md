# Hosted staging rehearsal

## Readiness

Local validation is complete for the current implementation. Hosted rehearsal
and release approval remain pending. No hosted environment, backup, restore
capability or deployment approval is confirmed by this record.

## Exact local rehearsal results

The current implementation was validated in a fresh disposable database
`bo_payment_operation_20261221` on an isolated PostgreSQL 19 local cluster at
`127.0.0.1:55434`, with Supabase-compatible `auth`/`storage` stubs and
hosted-Supabase default privileges. The local server was stopped after the
rehearsal; the existing `bo_local_harness` on port `55432` was not reset or
modified. No Supabase or remote host was contacted.

Recorded results:

- 29 standard migrations applied successfully in dependency order (13 Customer-App,
  16 Power-Pilot), including Power-Pilot `20261221120000_invoice_quotation_integrity.sql`,
  `20261221130000_quotation_downstream_lifecycle.sql`, and
  `20261221140000_document_pricing_history.sql`, payment bridge
  `20261221150000_payment_operation_idempotency.sql`. The release-gated
  retirement draft was loaded separately from outside the migration directory.
- Customer-App SQL suites `00-helpers.sql`, `01-catalog-postflight.sql`,
  `02-rls-direct-write.sql`, `03-ownership-trigger.sql`,
  `04-claim-and-portal.sql`, `05-admin-operations.sql`,
  `06-edge-primitives.sql`, and `07-business-structure.sql` all passed.
- All 4 real concurrency checks passed: atomic claim serialization, no payment
  overpayment, same-operation retry serialization, and five-photo cap under
  concurrent append.
- Power-Pilot SQL suites `document-priced-workflow.sql`,
  `document-workflow.sql`, `document-integrity.sql`, and
  `quotation-lifecycle.sql`, `payment-legacy-compatibility.sql`,
  `payment-operation-idempotency.sql`, and `payment-retirement.sql` all passed
  with rolled-back fixtures.
- The payment bridge migration reapplied idempotently; the six-argument wrapper
  succeeded through the ledger before the later retirement migration removed it.
- Customer-App application checks: `npm test` 72/72 passing; `npm run lint` 0
  errors and 6 existing warnings; `npm run build` passed; `npx --yes deno check
  supabase/functions/bo-api/index.ts` passed; harness syntax check passed.
- Power-Pilot application checks: `npm test` 19/19 passing; `npm run typecheck`
  passed; `npm run lint` 0 errors and 2 existing warnings; `npm run build`
  passed.

The local PostgreSQL harness does not establish hosted Auth, Storage,
PostgREST, Edge Function, Worker, Turnstile, CORS, or browser UI behavior.

## Documented migration sequence

For a fresh isolated environment, use the dependency-ordered 29-standard-migration
sequence in `MIGRATION_RECONCILIATION.md` section 4.1. The nine entries below
are the conditional production reconciliation sequence from section 4.2, not a
fresh-environment bootstrap. Applicability must be established for the approved
target before execution. This list does not authorize execution.

1. Power-Pilot `20261217190000_admin_request_contract_hardening.sql`
2. Power-Pilot `20261218090000_customer_portal_and_booking_integrity.sql`
3. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
4. Customer-App `20261220190000_reconcile_direct_write_security.sql`
5. Customer-App `20261220200000_preserve_service_role_booking_ownership.sql`
6. Customer-App `20261220300000_harden_customer_request_claim.sql`
7. Power-Pilot `20261221120000_invoice_quotation_integrity.sql`
8. Power-Pilot `20261221130000_quotation_downstream_lifecycle.sql`
9. Power-Pilot `20261221140000_document_pricing_history.sql`
10. Apply Power-Pilot `20261221150000_payment_operation_idempotency.sql` as the
    bridge. Deploy the updated Power-Pilot client and verify seven-argument
    calls plus absence of legacy six-argument calls for the approved observation
    window. Only after approval, promote the outside-directory retirement draft
    into a newly timestamped standard migration.

Read-only production inspection identified remote-only migration
`20261218184425` as `20261218184425_revoke_elevated_public_table_privileges.sql`
(`REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;`). Earlier reconciliation notes did not identify it.
Its effective production grants still require verification.
Reconcile the historical record and intended target state before approving a
plan.

## Verification status

| Scope | Status | Evidence and limitations |
| --- | --- | --- |
| Local | Verified | Fresh isolated PostgreSQL 19 rehearsal with 29 standard migrations plus a separately loaded release-gated draft, Customer-App SQL suites `00`-`07`, four concurrency checks, document/payment SQL coverage, bridge reapply, and old-client wrapper coverage before retirement. Uses Supabase-compatible stubs; does not prove hosted runtime behavior or production schema/data equivalence. |
| Staging | Not verified; read-only inspection only | Existing staging `lmvxwdienyzdkrghoumd` is schema-divergent and not an approved rehearsal target. No staging migration, deployment, or hosted runtime test was performed. |
| Production | Read-only verification only | Current migration/catalog checks confirm missing checkpoint prerequisites and retained direct-write policy/grant surfaces; see `docs/MIGRATION_RECONCILIATION.md` Section 3. No production DDL or deployment was performed. Backup/restore evidence and hosted runtime remain unverified. |
| Hosted staging rehearsal | Not yet verified | Requires an approved isolated target, baseline, backup/restore evidence, and authorization. |
| Production migration readiness | Not yet verified | Requires read-only production catalog and historical data checks, duplicate/mismatch reconciliation, backup/snapshot evidence, and release approval. |
| Hosted runtime smoke tests | Not yet verified | Auth, Storage API, PostgREST, Edge Function, Worker, Turnstile, CORS, strict-mode rollout, and browser UI flows (including priced save and revision preview) remain pending. |

## Environment differences

| Environment | Evidence and limitations |
| --- | --- |
| Production | Shared by both applications. Read-only inspection identified `20261218184425` as `revoke_elevated_public_table_privileges`; current effective schema, data exceptions, and backup/restore evidence are not fully verified. No changes authorized. |
| Existing staging | Current read-only inspection confirms schema divergence and that it is unsafe for blind `supabase db push`: its legacy six-argument payment RPC omits the operation UUID required by the ledger trigger; required customer/quotation columns and portal/claim functions are missing; token-authorized request INSERT/DELETE policies remain. A local forward correction now aligns the payment contract but has not been applied to staging. Current backup/PITR state was not returned by project metadata; earlier inventory reported no physical backups listed and PITR disabled. No approval to reuse or modify it is recorded. |
| Local validation | Fresh isolated PostgreSQL 19 with Supabase-compatible stubs, 29 standard migrations in dependency order, SQL suites `00`-`07`, payment ledger/trigger tests, four concurrency checks, bridge reapply, and separately loaded retirement draft. Does not establish hosted Auth, Storage, PostgREST, Edge, Worker, Turnstile, CORS, or browser UI behavior. |

Existing staging is therefore not approved for the final rehearsal. Production
findings cannot establish staging's state. An owner must document a separate
staging baseline, resolve the schema conflicts, and approve a suitable isolated
target. Creating a project requires separate approval.

## Backup and restore evidence

- **Backup availability** - Record the target, backup identifier, timestamp, scope, retention, location and responsible owner. Current availability is unconfirmed. Earlier staging inspection reported no physical backups listed and PITR disabled; current project metadata did not expose backup/PITR status.
- **Tested restoration** - Record the restore rehearsal date, target, outcome, recovery time and evidence reference. A backup's existence does not establish successful restoration.
- **Approved recovery plan** - Record the owner, approval reference, procedure, acceptable data loss and limitations. An approved plan alone does not establish a tested restore.

Confirm the required evidence before any hosted change. Keep credentials and
backup contents out of this document.

## Functional rehearsal cases

Use approved synthetic data in the approved rehearsal environment. Record each
case independently. All cases below are pending.

| ID | Workflow | Expected result | Actual result / evidence |
| --- | --- | --- | --- |
| B1 | Submit an anonymous booking | One request appears with the submitted details and no account association. | Pending |
| B2 | Submit an authenticated booking | One request appears in the signed-in customer's history. | Pending |
| T1 | Look up a request by reference | The matching request opens. | Pending |
| T2 | Update request status in Power Pilot | Tracking reflects the current status. | Pending |
| T3 | Send a customer message, then reload both views | The message persists once in both views. | Pending |
| T4 | Send an admin reply | The reply appears in the customer conversation. | Pending |
| P1 | Upload a valid photo batch | Accepted files are present in the intended storage destination. | Pending |
| P2 | Check the request after upload and reload | Each accepted photo is attached once. | Pending |
| P3 | Attempt an upload exceeding the documented limit | Excess photos are rejected with a clear message. | Pending |
| A1 | Sign in on another device | Account history displays the signed-in booking. | Pending |
| A2 | Sign in with the verified email and link an existing request | The eligible request appears in account history. | Pending |
| D1 | View published quotations and invoices | Published customer documents display with correct details; drafts and internal notes are excluded. | Pending |
| D2 | View payment history | Recorded payments and references appear with correct amounts. | Pending |
| W1 | Create a job from a request | The job appears with the expected assignment. | Pending |
| W2 | Update job status | The linked request and customer tracking reflect the status. | Pending |
| W3 | Save a priced quotation or invoice with discount and tax | Line inputs, original prices, discount, totals, and revision history persist correctly. | Pending |
| W4 | Convert a quotation to invoice and job | Pricing inputs and items copy; approved quotation stays approved; legacy sent quotation becomes converted; duplicate conversion is rejected; historical converted quotation cannot link new records. | Pending |
| W5 | Record a partial payment | Status is partial and the remaining balance is correct. | Pending |
| W6 | Record the final payment | Status is paid and the total matches the amount due. | Pending |
| W7 | Edit an existing quotation/invoice and preview revisions | Prior financial snapshot appears; customer reassignment, approved quotation edits, and paid invoice edits are rejected; legacy save remains compatible. | Pending |

For each case record the run date, tester, application versions, environment,
actual result, pass/fail, evidence reference and issue owner. Store evidence
without credentials or unnecessary personal data.

## Approval gates

The deployment order in `PRODUCTION_RELEASE_CHECKLIST.md` section 3 is the
reference for an approved release. Document the target-specific plan and
approvals before proceeding.

1. Confirm target baseline, backup and authorization.
2. Complete only the approved database changes in the applicable order.
3. Record post-migration verification against the approved checklist before releasing applications.
4. After separate authorization, release the approved application components in the documented order.
5. Record functional results and the release owner's decision before proceeding further.

- [ ] Identify the isolated target and confirm production and existing staging are protected.
- [ ] Record application versions, target baseline and approved conditional migration plan.
- [ ] Confirm backup and recovery evidence and name the recovery owner.
- [ ] Obtain explicit approval for the specific hosted changes, scope and window.
- [ ] Record functional results and resolve or accept failures with the release owner.
- [ ] Obtain separate deployment approval before any production release.

Release owner __________  Decision __________  Approval reference __________  Date __________

## Rollback and recovery decisions

- [ ] Pause the rehearsal on unexpected results and record the time and affected workflows.
- [ ] Preserve evidence and notify the designated owner.
- [ ] Assess whether application rollback, a reviewed forward correction or restore is appropriate.
- [ ] Confirm restore scope and potential data loss before authorizing recovery.
- [ ] Record the decision, approver, recovery owner and outcome.
- [ ] Verify core workflows after recovery and obtain approval before resuming.
