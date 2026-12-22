# B.O Electrical Solutions — Final Local Release Package

**Prepared:** 2026-12-22 (local workspace)  
**State:** Local implementation and regression checks complete for the scoped work. Staging is not ready and nothing in this document authorizes a hosted write or deployment.

## Release decision

The next milestone is a controlled staging release. Local code and SQL tests do not verify the live staging catalog, real customer data, hosted authorization behavior, Storage objects, deployed Edge version, or recovery. A release owner must complete the hosted evidence gates below before approving any change.

## Workflow status

| Workflow | State | Evidence and limit |
| --- | --- | --- |
| Customer registration/login and account ownership | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Local auth request tests, ownership/claim SQL regressions, typecheck/build. Real Auth confirmations, session behavior, and staging claims need synthetic hosted smoke tests. |
| Booking and validation | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Canonical request contract tests and SQL security/reconciliation tests pass locally. Public Edge route and Turnstile need staging config/runtime verification. |
| Customer request claim and ownership | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Atomic claim/ownership SQL tests and Edge contract tests pass against local PostgreSQL. Hosted identity/data authorization has not been exercised. |
| Live tracking, messaging, photos, document access | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Local contracts and database authorization regressions pass. Real private Storage upload/read, customer/admin two-way messages, and live tracking require staging smoke tests with synthetic accounts/objects. |
| Customer notifications | BLOCKED | No verified end-to-end delivery evidence for email, push, or another external notification channel. In-app state/messages do not establish delivery. Confirm the required channel and hosted provider/config before release. |
| PWA install and offline behavior | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Production PWA build generates service worker and manifest. Browser install prompts, offline cache behavior, and mobile devices were not exercised. |
| Requests, customers, technician assignment and availability | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Power Pilot unit/typecheck/lint/build checks and SQL workflow coverage pass locally. Real user permissions and staging records remain unverified. |
| Job status, history, tracking relationship | IMPLEMENTED BUT NOT END-TO-END VERIFIED | New durable status-history table/trigger and local SQL regression pass; customer tracking mapping is unit-tested. Hosted trigger identity and UI updates need staging smoke. |
| Quotations, revisions and customer delivery | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Priced save, revision, approval and conversion SQL tests pass locally. Actual email/customer delivery is not verified; the customer portal exposes accessible documents when linked and authorized. |
| Invoices, revisions, partial/final payment and duplicate prevention | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Local PostgreSQL tests cover payment ledger/idempotency, invoice state synchronization, amount reconciliation, quote/job relationship, and concurrent payments. No hosted financial row has been exercised. |
| Expenses, inventory and reports | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Existing local modules remain; shared outstanding-balance calculation now includes completed unpaid jobs and avoids counting a linked request twice. No full reconciliation against staging records or period-specific historical balances has been performed. Reports explicitly show current outstanding balance. |
| Full booking-to-completion integration | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Synthetic PostgreSQL integration regression now covers booking → linked job → assigned technician/status → linked quotation → invoice → partial/final payment → completion. It is not a real hosted end-to-end run. |
| `bo-api` Edge package | IMPLEMENTED BUT NOT END-TO-END VERIFIED | Required routes are statically checked; package hashes match current local source; config/secret checklist and exact command are present. Deno dependency resolution and Supabase bundling are unverified because Deno and Supabase CLI are unavailable. |
| Staging database/Storage recovery | BLOCKED | Current backup/PITR and Storage recovery evidence, restore test, RPO/RTO, and object recovery method remain unverified. |

## Final local quality checks

- Customer-App unit/security/contract suite: **81/81 passed**.
- Power Pilot unit/contract suite: **22/22 passed**.
- Local PostgreSQL rehearsal: **36 standard migrations** and SQL suites passed, including ownership/RLS, request contract, documents, quotation lifecycle, invoice/payment reconciliation, job status history, full booking-to-payment integration, and concurrent claim/payment/photo checks.
- Customer-App TypeScript production build and PWA generation: **passed**.
- Power Pilot TypeScript check and production build: **passed**. Bundle-size warning remains (about 575 KB minified JS).
- Both linters: **0 errors** after fixing the package script syntax. Customer-App has six existing React/Fast Refresh warnings; Power Pilot has two Fast Refresh warnings.
- `git diff --check`: no whitespace errors; Git reported normal CRLF conversion notices.
- Route/package test: **2/2 passed**.
- Staging migration history validator: must continue to report unresolved history/mappings as HOLD. Its rejection is expected and must not be “fixed” by editing hosted history or asserting mappings without evidence.

## Forward-only staging migration release order

The source sequence below is a **candidate dependency order**, not a statement that a file is missing from staging. The release allowlist must include only files whose exact preconditions are satisfied by a new, positively identified, read-only staging baseline and a separately approved release bundle. The current 28 history rows are not a schema baseline.

1. Power Pilot `20261217190000_admin_request_contract_hardening.sql` — only if its exact policy/function/grant fingerprint is absent and its preflight is clean.
2. Power Pilot `20261218090000_customer_portal_and_booking_integrity.sql` — only if required nullable links and portal/booking contracts are absent and customer consistency checks are clean.
3. Power Pilot `20261218185659_reconcile_staging_schema_payment.sql` — only if the payment columns/ledger/RPC/trigger fingerprint indicates the expected gap; resolve duplicate, invalid, and mismatched financial data first.
4. Customer-App `20261218190000_production_edge_api_prerequisites.sql` — only if Edge primitive objects and grants are absent or demonstrably incorrect.
5. Customer-App `20261220190000_reconcile_direct_write_security.sql` — only after the complete policy, table/column grant, default privilege, and Storage policy comparison.
6. Customer-App `20261222110000_reconcile_staging_booking_security.sql` — supersedes the ownership/claim behavior represented by Customer-App `20261220200000` and `20261220300000`. Do not run the older pair first solely to satisfy file order; do not record them as applied unless executed.
7. Power Pilot `20261222120000_reconcile_document_lifecycle.sql` — only after base save/convert bodies, data integrity, revision data, and duplicate downstream-link preflights pass.
8. Power Pilot `20261222130000_sync_technician_job_availability.sql` — only when technician availability synchronization is absent and no conflicting historical assignments exist.
9. Power Pilot `20261222140000_reconcile_invoice_payment_state.sql` — only after financial mismatch/overpayment preflight is clean or explicitly reconciled and backed up.
10. Power Pilot `20261222150000_job_status_history.sql` — add history capture after confirming existing status semantics and admin identity.
11. Power Pilot `20261222160000_link_quotations_to_existing_jobs.sql` — only after quote/job/customer duplicate and mismatch checks pass. This keeps a pre-existing booking job connected through quote, invoice, and payment.

Do not include older/superseded migrations just because they appear in the local directory. Do not run unrestricted `supabase db push`. If the tooling cannot execute the approved files alone, stop and prepare a reviewed release bundle. Capture before/after schema fingerprints and SQL output for every file. If any preflight finds ambiguous/orphaned records, stop the sequence and get a data-specific decision; never delete or silently relink records to make a migration pass.

## Migration history handling

- Never mark a migration applied unless that exact SQL was executed successfully against staging.
- Never replay unknown SQL based on a version/name match, visible database objects, or the 28-row history list.
- Do not delete, rewrite, or backfill history rows to make the CLI green.
- The database catalog and the recorded history are separate evidence. Reconcile them through a reviewed allowlist and recorded fingerprints; maintain HOLD for unresolved provenance.
- Prefer an explicit migration-file invocation/release bundle that cannot replay unknown files. If an approved mechanism cannot safely do this, the release is blocked pending a reviewed baseline/history strategy.

The current per-version decision and checksum-pinned forward-only candidate list are in [STAGING_HISTORY_DISCREPANCY_RESOLUTION.md](STAGING_HISTORY_DISCREPANCY_RESOLUTION.md) and [STAGING_FORWARD_ONLY_ALLOWLIST.json](STAGING_FORWARD_ONLY_ALLOWLIST.json). The allowlist validator passes SQL integrity checks but deliberately reports `HOLD`; this validates local candidate bytes, not staging preconditions or authorization.

## `bo-api` package and deployment instructions

Package: [`release-packages/staging-bo-api`](../release-packages/staging-bo-api/DEPLOYMENT.md). Its manifest carries hashes for the packaged function/shared TypeScript sources and `supabase/config.toml`. Route tests verify the required booking, message, photo, access-token, claim, and account handlers in the local source. Do not regenerate over the existing package without first preserving/reviewing its contents.

From the package root, after staging identity, secrets, source hashes, Deno/Supabase build, and approval are confirmed:

```powershell
supabase functions deploy bo-api --project-ref lmvxwdienyzdkrghoumd
```

This is prepared only; it has not been executed. Check only secret names/presence and secure parity—never print values. Validate `SUPABASE_URL`, one supported server key, `EDGE_PROXY_SIGNING_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `TURNSTILE_SECRET`, `REQUIRE_SIGNED_PROXY`, and optional Turnstile hostnames. Gateway `verify_jwt = false` makes Edge-level signature/session verification essential.

## Cloudflare and application configuration

The production `wrangler.jsonc` remains unchanged. A dedicated `wrangler.staging.jsonc` now targets the verified staging Supabase URL and a new `bo-electrical-customer-staging` Worker on the verified `bradleyodindo.workers.dev` subdomain. Customer-App uses:

```powershell
npm.cmd run deploy:staging
```

This command refuses to build unless staging `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITEKEY`, and `VITE_BO_API_URL` are present. Worker secrets still require staging-only `SUPABASE_ANON_KEY` and `EDGE_PROXY_SIGNING_SECRET`; the Edge signing secret must match using secure verification. Never put service-role or signing secrets in browser variables. No wildcard origins are configured. Wrangler is not authenticated on the current workstation, and no Worker has been deployed.

Power Pilot uses the existing Pages account for production, so its staging release must use a separate `bo-power-pilot-staging` Pages project and the staging-only URL/key in `.env.staging`. Its prepared command is `npm.cmd run deploy:staging`. The existing `bo-power-pilot` Pages project currently points to production and must not be used for staging. Cloudflare API reauthorization/CLI login is still required before either staging app can be deployed.

## Recovery requirements

The cost-effective alternative is documented in the Power Pilot repo at `docs/STAGING_RECOVERY_BACKUP.md`. It uses the private Power Pilot GitHub repository, daily encrypted Actions artifacts with seven-day retention, a 16 MiB compressed-size guard, a separate Storage object snapshot, and a disposable local Supabase restore rehearsal. It creates no separate paid service, but the shared GitHub Actions/Packages free quota must be checked before activation to prevent overage. The workflow and script are prepared locally but are not pushed or active; repository secrets/variables are not configured, and no artifact or restore rehearsal exists yet.

Before any hosted schema write or staging application deployment, the release owner must provide:

- The first successful encrypted database/Storage backup artifact, its artifact ID/hash and timestamp, and a named operator with the offline age identity.
- A successful restore rehearsal of the decrypted artifact to an isolated local Supabase/PostgreSQL target, with schema/data, object hash, and linkage checks plus measured RPO/RTO.
- A recurring job status/alert check. The job fails closed above its 16 MiB limit; expansion needs a quota check and separate cost approval.
- Pre-release exports of relevant schema/policies/grants/function definitions and encrypted data-only backup evidence appropriate for the approved window.
- Stop/rollback authority and a communication path. Do not proceed if recovery evidence is missing or untested.

Rollback is forward-only for schema: stop traffic or disable the affected application path, restore the approved database recovery point when data/schema rollback is required, restore Storage independently, then deploy a previously approved compatible app/Edge/Worker artifact. Do not run destructive reverse SQL or edit migration history. If restoration is not verified, keep the release stopped rather than improvise.

## Post-deployment assertions

Use synthetic staging users/records only. Capture timestamps, app/function versions, request IDs, and sanitized results.

1. Reconfirm project ref and production separation before commands; verify migration allowlist hash and each migration postflight.
2. Confirm no unexpected schema/history rows and no invalid/unvalidated constraint states.
3. Verify effective table/column grants and RLS for anon, authenticated owner, administrator, and service role; verify Storage policy/object access boundaries.
4. Register/confirm customer → create booking → claim under confirmed identity → Power Pilot request → assign available technician → change status → verify status history and customer tracking.
5. Test two-way messages and private photo upload/read using synthetic objects; verify unauthorized account/token denial and rate limits.
6. Create/edit/revise/deliver a quotation linked to the existing job; approve and verify job/request totals; convert to invoice and verify one invoice/job relationship.
7. Record partial payment, retry the same operation, record final payment, and verify ledger, invoice, request, job, and outstanding totals with no duplicate/overpayment.
8. Complete/cancel a second job edge case and verify histories and reports reconcile to database rows; check expense/inventory mutations and summaries.
9. Verify customer document authorization, PWA installation/offline behavior on supported mobile browsers, loading/error/empty states, and notification delivery if a provider is configured.
10. Verify Edge routes, logs, runtime config presence without secret output, and Worker-to-Edge signature parity. Confirm recovery monitoring and stop/rollback trigger.

Any failed assertion blocks the release; preserve sanitized evidence and stop at that gate.

## Separate approvals required

- Each staging database migration/write and any data repair/backfill.
- Any migration history metadata change, if a later evidence-based method is proposed.
- Supabase Edge Function deployment and staging secret/config changes.
- Cloudflare Worker deployment and route/DNS/config changes.
- Customer-App staging release and Power Pilot staging release.
- Database or Storage restore/PITR operation.
- Any production command/change (separate production authorization and release plan required).

Local tests, package preparation, and this report grant none of these approvals.
