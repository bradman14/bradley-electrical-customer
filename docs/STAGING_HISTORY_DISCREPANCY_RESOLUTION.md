# Staging migration-history discrepancy resolution

**Target:** `lmvxwdienyzdkrghoumd` (`bo-electrical-staging`)  
**Inspection evidence:** [Gate 1 catalog baseline](STAGING_RELEASE_GATE1_BASELINE_20261222T183115Z.md)  
**Per-version ledger:** [28-entry reconciliation manifest](staging-migration-history-reconciliation.json)

## Decision

The recorded history is not a recoverable exact sequence. The local investigation found 24 historical candidate SQL files, zero exact staging SQL bodies, and zero confident mappings. Four of the 28 versions have no historical SQL candidate at all. All 28 recorded entries therefore remain **HOLD**. Do not insert/delete/repair history rows and do not replay candidate files based on their names.

Release uses the actual catalog as its starting state. Apply only new, forward-only reconciliation SQL whose live preflight proves a specific operation is missing or incorrect. Each executed reconciliation file gets its own new history row and postflight evidence. The original 28 rows remain untouched and unresolved; this does not establish an exact historical staging sequence.

## Four prerequisites

| Prerequisite | Local SQL | Catalog evidence | Release treatment |
| --- | --- | --- | --- |
| Admin request contract hardening | Power Pilot `20261217190000_admin_request_contract_hardening.sql` recovered | Staging still had request delete policy/grant exposure; full function/policy equivalence was not proven | Run only after live policy/grant/function preflight; keep any data conflicts on HOLD |
| Customer portal and booking integrity | Power Pilot `20261218090000_customer_portal_and_booking_integrity.sql` recovered | Customer/request links and portal ownership contract were incomplete in the captured catalog | Run only after orphan, duplicate, and ownership preflight |
| Atomic document save | Power Pilot `20261205150000_atomic_document_save.sql` recovered | Existing staging RPC definitions did not preserve the required job/document lifecycle | Correct through the newer document lifecycle reconciliation after body/data preflight |
| Quotation conversion | Power Pilot `20261207213428_atomic_quote_conversion.sql` recovered | Existing conversion flow did not preserve the existing booking job relationship | Correct through the newer document lifecycle and quote/job link reconciliations after duplicate/mismatch preflight |

Local SQL existence establishes implementation provenance only. It does not establish that staging ran that body. All four prerequisites remain `stagingFunctionalityVerified: false` in the manifest until live postflight evidence is captured.

## Forward-only candidate allowlist

This is the exact reviewed candidate order. A candidate is skipped only when a new read-only preflight proves its complete intended effect is already present and correct. A failed or ambiguous preflight stops the sequence; it never authorizes data repair or destructive cleanup.

1. Power Pilot `20261217190000_admin_request_contract_hardening.sql`
2. Power Pilot `20261218090000_customer_portal_and_booking_integrity.sql`
3. Power Pilot `20261218185659_reconcile_staging_schema_payment.sql`
4. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
5. Customer-App `20261220190000_reconcile_direct_write_security.sql`
6. Customer-App `20261222110000_reconcile_staging_booking_security.sql`
7. Power Pilot `20261222120000_reconcile_document_lifecycle.sql`
8. Power Pilot `20261222130000_sync_technician_job_availability.sql`
9. Power Pilot `20261222140000_reconcile_invoice_payment_state.sql`
10. Power Pilot `20261222150000_job_status_history.sql`
11. Power Pilot `20261222160000_link_quotations_to_existing_jobs.sql`

The Customer-App `20261220200000` and `20261220300000` migrations are superseded by item 6 and are excluded. Historical rows are not rewritten to make the local CLI appear synchronized. Do not use unrestricted `supabase db push`.

## Execution gate

Before applying any candidate, capture exact schema/table/column, constraint, index, policy, grant, function-body and trigger fingerprints relevant to that file. Verify its embedded preflight and postflight against the current staging catalog. After each approved file, record its exact SHA-256, new migration row, result and postflight. Stop on the first mismatch. Staging writes remain blocked until the encrypted recovery workflow has run successfully and its disposable restore rehearsal passes.
