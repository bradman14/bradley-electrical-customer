# Production Customer-App Release Checklist

This checklist covers the production signed API proxy release, the shared
database migration reconciliation, Edge Function and Worker deployment, database
verification, smoke tests, rollback, and final release sign-off.

Do not execute deployment or remote migration steps until the release is
approved and the blockers in Section 8 are resolved. No production secrets,
migrations, Edge Functions, or Worker deployments have been changed by this
preparation work.

See `docs/MIGRATION_RECONCILIATION.md` for the full 29-standard-migration inventory,
dependency-ordered plan, read-only findings for remote migration
`20261218184425` (identified as `revoke_elevated_public_table_privileges`), and
read-only SQL verification queries.

## 1. Required configuration

### 1.1 Secrets

Generate independent random values locally in PowerShell. Do not paste values
into chat, GitHub, source files, or `.env` files.

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$proxySecret = [Convert]::ToBase64String($bytes)
$proxySecret
```

Use a second fresh 32-byte value for the rate-limit secret:

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$rateLimitSecret = [Convert]::ToBase64String($bytes)
$rateLimitSecret
```

Required Cloudflare Worker secrets/variables:

| Location | Name | Value / requirement |
| --- | --- | --- |
| Cloudflare Worker secret | `SUPABASE_ANON_KEY` | Production public Supabase anon/publishable key. Never a service-role key. |
| Cloudflare Worker secret | `EDGE_PROXY_SIGNING_SECRET` | The proxy secret generated above; exactly matches the Edge Function value; at least 32 characters. |
| Cloudflare Worker var (`wrangler.jsonc`) | `SUPABASE_URL` | `https://spnhijwecvqpjaobnsrg.supabase.co` (already configured). |
| Cloudflare Worker var (`wrangler.jsonc`) | `ALLOWED_ORIGINS` | Exact production/legacy/Capacitor/dev origin list, identical to Edge Function `ALLOWED_ORIGINS`. No wildcards. |

Set Worker secrets with Wrangler prompts (never pass values on the command line
or store them in files):

```powershell
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put EDGE_PROXY_SIGNING_SECRET
```

Required Supabase Edge Function secrets:

| Location | Name | Value / requirement |
| --- | --- | --- |
| Supabase Edge Function secret | `EDGE_PROXY_SIGNING_SECRET` | Exact same name/value as the Worker secret; at least 32 characters. |
| Supabase Edge Function secret | `RATE_LIMIT_HMAC_SECRET` | Independent 32+ character secret; must differ from the proxy secret. Edge-only; the Worker does not need it. |
| Supabase Edge Function secret | `TURNSTILE_SECRET` | Cloudflare Turnstile widget secret for booking and photo-upload verification. Fails closed when missing. |
| Supabase Edge Function secret | `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`, or `SUPABASE_SECRET_KEYS` with `default`) | Existing server/service-role secret used only by the Edge Function admin client. Never exposed to the browser or Worker. |
| Supabase Edge Function variable | `REQUIRE_SIGNED_PROXY` | Set exactly `false` for the initial compatibility rollout. Only lowercase `false` enables legacy compatibility; unset, `true`, `FALSE`, or malformed values keep strict mode. Change to `true` (or unset) only after the monitoring window in Section 5. |
| Supabase Edge Function variable | `TURNSTILE_HOSTNAMES` (optional) | If set, exactly `bradley-electrical.bradleyodindo.workers.dev,app.boelectrical,bradley-electrical-customer.bradleyodindo.workers.dev`. |

`SUPABASE_URL` is provided automatically by the Supabase Edge Function runtime.
Set Edge secrets through the Supabase Dashboard (Edge Functions → Secrets) or
the approved secret manager/CLI prompt. Never print or commit them.

### 1.2 Frontend build environment variables

Configure these in the production build environment before running
`npm run build`:

| Variable | Requirement |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://spnhijwecvqpjaobnsrg.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Production public anon/publishable key only |
| `VITE_TURNSTILE_SITEKEY` | Production Cloudflare Turnstile widget sitekey (public) |
| `VITE_BO_API_URL` | `https://bradley-electrical.bradleyodindo.workers.dev/api` |
| `VITE_ANDROID_APK_URL` (optional) | Official HTTPS URL of the signed/released APK, or blank |

Never place a Supabase service-role/secret key, Turnstile secret, or signing
secret in any `VITE_` variable, browser code, or committed `.env` file.

### 1.3 Turnstile and CORS consistency

- Cloudflare Turnstile managed widget hostnames must include exactly:
  `bradley-electrical.bradleyodindo.workers.dev`,
  `bradley-electrical-customer.bradleyodindo.workers.dev`, and
  `app.boelectrical`. Do not add `localhost`, `capacitor://localhost`, or local
  Vite origins to production Turnstile hostnames.
- `TURNSTILE_HOSTNAMES` (if set) must match that list.
- Allowed origins must be identical in `wrangler.jsonc` (`vars.ALLOWED_ORIGINS`)
  and `supabase/functions/bo-api/index.ts` (`ALLOWED_ORIGINS`):
  - `https://bradley-electrical.bradleyodindo.workers.dev`
  - `https://bradley-electrical-customer.bradleyodindo.workers.dev`
  - `https://app.boelectrical`
  - `https://localhost`
  - `capacitor://localhost`
  - `http://localhost:5173`, `http://127.0.0.1:5173`,
    `http://localhost:4173`, `http://127.0.0.1:4173`
- No wildcard origins. If a custom production domain is added, update both
  files and redeploy both Worker and Edge Function.

## 2. Database prerequisites and exact migration order

### 2.1 Blockers to resolve first

1. Confirm the read-only finding for remote migration `20261218184425`
   (`20261218184425_revoke_elevated_public_table_privileges.sql`, revoking
   `TRUNCATE`, `REFERENCES`, `TRIGGER`, and `MAINTAIN` on all `public` tables
   from `anon` and `authenticated`) against the effective production grants and
   account for it in the approved plan. Do not assume it equals Power-Pilot
   `20261218090000`. See `docs/MIGRATION_RECONCILIATION.md` Section 3 and
   Section 5.
2. Use the current read-only snapshot in
   `docs/MIGRATION_RECONCILIATION.md` Section 3. It confirms production is
   missing `service_requests.customer_id`, `jobs.quotation_id`, the atomic Edge
   claim RPC and all document-pricing effects; the existing portal RPCs are
   `SECURITY INVOKER`, not the required `SECURITY DEFINER`. Existing direct-write
   policies/grants also need reconciliation. Recheck the full catalog before
   release and check historical data exceptions: duplicate non-null
   `invoices.quotation_id`/`jobs.quotation_id` values, mismatched
   quotation/customer/job links, historical `converted` quotations, and existing
   document totals.
3. Confirm an approved staging rehearsal target and backup/restore evidence.
   Existing staging `lmvxwdienyzdkrghoumd` is schema-divergent: migration
   `20261211080022` adds `payment_history.operation_id` while Power-Pilot
   `20261218090000` inserts without `operation_id`; staging
   lacks `service_requests.customer_id`, `jobs.quotation_id`,
   `customers.auth_user_id`, portal/claim/ownership functions, and still has
   legacy token-authorized request INSERT/DELETE policies. Current project
   metadata did not return backup/PITR status; earlier inspection reported no
   physical backups listed and PITR disabled. Confirm current backup/restore
   evidence with the owner. Do not use blind `supabase db push`.
4. Obtain explicit approval for the production migration plan and database
   backup/snapshot. Do not repair migration history, mark migrations applied, or
   run `supabase db push` against the shared production project without an
   approved reconciliation plan.

### 2.2 Production pending sequence (after blockers are resolved)

Apply in this exact order, only for migrations/effects proven missing by
read-only inspection:

1. Power-Pilot `20261217190000_admin_request_contract_hardening.sql` (if missing)
2. Power-Pilot `20261218090000_customer_portal_and_booking_integrity.sql` (if missing)
3. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
4. Customer-App `20261220190000_reconcile_direct_write_security.sql`
5. Customer-App `20261220200000_preserve_service_role_booking_ownership.sql`
6. Customer-App `20261220300000_harden_customer_request_claim.sql`
7. Power-Pilot `20261221120000_invoice_quotation_integrity.sql`
8. Power-Pilot `20261221130000_quotation_downstream_lifecycle.sql`
9. Power-Pilot `20261221140000_document_pricing_history.sql`

Critical ordering constraints:

- Customer-App `20261218190000` requires the three portal RPCs to already be
  `SECURITY DEFINER` (from Power-Pilot `20261218090000`) and revokes schema
  `private` `USAGE` from `authenticated`; the portal functions do not depend on
  that privilege afterward.
- Customer-App `20261220190000` closes direct client booking, photo, message,
  location, storage, and DELETE privileges/policies, while preserving
  Power-Pilot admin policies/grants and the portal RPCs. **Do not re-run
  Power-Pilot `20261218090000` after it**, because that migration re-grants
  direct client booking/message/location privileges.
- Customer-App `20261220200000` preserves verified service-role booking
  ownership and clears unverified/missing ownership; it requires the Power-Pilot
  ownership trigger to exist.
- Customer-App `20261220300000` adds the service-role-only
  `bo_edge_claim_customer_request` RPC used by the updated `bo-api`. **Deploy
  the updated Edge Function only after this migration is applied.**
- Power-Pilot `20261221120000` requires Power-Pilot through `20261218090000`,
  existing `bo_jobs_quotation_unique`, `bo_convert_quotation(uuid,text)`, and
  existing invoice/job quotation columns. Reconcile duplicate non-null invoice
  quotation references before creating `bo_invoices_quotation_unique`. New
  linked invoices accept `draft`, `sent`, or `approved` quotations and reject
  `converted`/`rejected`; historical converted quotations remain unchanged.
- Power-Pilot `20261221130000` requires `20261221120000`. It keeps newly
  approved quotations approved after conversion, leaves legacy `draft`/`sent`
  conversions as `converted`, links an existing invoice to a newly created job,
  and does not replace `bo_convert_quotation`. Duplicate job/invoice conversion
  prevention remains in the existing RPC plus unique quotation indexes.
- Power-Pilot `20261221140000` requires `20261221130000` and
  `bo_save_document(text,uuid,uuid,numeric,date,date,text,jsonb)`. It adds
  nullable line pricing inputs, empty `revision_history` arrays for existing
  documents, revision snapshot triggers, conversion pricing-input copy, and the
  hardened `bo_save_document_priced` RPC (`SECURITY INVOKER`,
  `search_path = ''`, admin check, executable by `authenticated`, revoked from
  `public`/`anon`). Deploy the updated Power-Pilot client after this migration;
  older clients remain compatible through the legacy `bo_save_document` RPC.

- Power-Pilot `20261221150000` is the payment bridge: it keeps the six-argument
  RPC as an authenticated wrapper into the ledger-backed seven-argument RPC.
  Apply the bridge, deploy the updated Power-Pilot client, and verify seven-
  argument usage plus absence of legacy calls for the approved observation
  window. Only after approval, promote
  `../bo-power-pilot/supabase/release-gated/retire_legacy_payment_rpc.draft.sql`
  into a newly timestamped standard migration. The draft is outside the
  standard migration directory and standard commands cannot discover it.

Never replay the early local-only Customer-App bootstrap migrations
(`20261205082125`, `20261205082804`, `20261205082815`) against production; they
could recreate broad grants and conflict with later hardening. The full
dependency-ordered 29-standard-migration sequence for fresh/rehearsal environments is in
`docs/MIGRATION_RECONCILIATION.md` Section 4.1.

### 2.3 Post-migration database verification

Run the read-only checks in `docs/MIGRATION_RECONCILIATION.md` Section 5 after
applying migrations and confirm:

- Portal RPCs (`bo_claim_customer_records()`, `bo_claim_request(uuid)`,
  `bo_customer_portal_data()`) are `SECURITY DEFINER`, authenticated-only, and
  not executable by `anon`.
- Edge RPCs (`bo_consume_edge_proxy_nonce(text)`,
  `bo_consume_edge_rate_limits(jsonb)`,
  `bo_append_customer_photos(uuid,text,text[])`,
  `bo_edge_claim_customer_request(uuid,text,uuid)`) are `SECURITY DEFINER`,
  service-role-only, and not executable by `anon` or `authenticated`.
- `bo_force_service_request_ownership` trigger is enabled, row-level, and
  `BEFORE INSERT` on `public.service_requests`.
- `anon` has no direct write privilege anywhere in `public`, no storage write
  privilege, and no `INSERT`/`UPDATE`/`DELETE` on `service_requests`,
  `request_messages`, or `electrician_locations`.
- `authenticated` has no direct booking/photo/message/location/storage write
  paths; admin column/table grants and Power-Pilot admin policies remain.
- `authenticated` has no `USAGE` on schema `private`; private Edge tables exist
  with RLS enabled and no client grants.
- The `service-photos` bucket is private with the 5 MiB limit and only
  `image/jpeg`, `image/png`, `image/webp` allowed.
- `bo_customer_portal_data()` returns only the signed-in account's customers,
  non-draft quotations, invoices, and payments.
- `bo_invoices_quotation_unique` and `bo_jobs_quotation_unique` exist and no
  duplicate non-null quotation links remain.
- Document integrity/lifecycle triggers exist and are enabled:
  `bo_invoice_quotation_job_link`, `bo_keep_approved_quotation_lifecycle`,
  `bo_check_quotation_job`, and `bo_link_invoice_to_new_quotation_job`.
- `document_items` has nullable `original_unit_price`, `discount_rate`, and
  `discount_amount`; `quotations` and `invoices` have `revision_history` default
  `'[]'`; existing rows were not rewritten or given invented history.
- Revision and conversion triggers exist: `bo_snapshot_quotation_revision`,
  `bo_snapshot_invoice_revision`, and `bo_copy_quotation_price_inputs`.
- `bo_save_document_priced(...)` is `SECURITY INVOKER` with `search_path = ''`,
  executable by `authenticated`, not executable by `anon`/`public`, and rejects
  non-admin sessions with `42501`.
- Approved quotations remain `approved` after conversion; legacy `draft`/`sent`
  conversions remain `converted`; historical converted quotations cannot
  receive new linked invoices/jobs; duplicate invoice/job conversion is
  rejected.

Local harness and SQL suites that assert these checks:

```powershell
$env:Path = 'C:\Program Files\PostgreSQL\19\bin;' + $env:Path
node scripts/local-db-harness.mjs
```

## 3. Deployment order

1. Confirm the read-only `20261218184425` finding and production catalog,
   confirm an approved staging rehearsal target and backup/restore evidence,
   create/confirm an approved database backup/snapshot, and obtain release
   approval.
2. Apply the pending migrations in the exact order in Section 2.2 through the
   approved database process. Do not use blind `supabase db push`.
3. Run the post-migration database verification in Section 2.3.
4. Configure all Supabase Edge Function secrets in Section 1.1, including
   `REQUIRE_SIGNED_PROXY=false` for the initial compatibility rollout.
5. Deploy the updated `bo-api` Edge Function source. `bo-api` is configured
   `verify_jwt = false` in `supabase/config.toml` and performs its own proxy
   signature, Turnstile, JWT, token, and rate-limit validation.
6. Configure Cloudflare Worker secrets (`SUPABASE_ANON_KEY`,
   `EDGE_PROXY_SIGNING_SECRET`) and confirm `wrangler.jsonc` vars.
7. Build the frontend with the production Vite variables in Section 1.2 and
   deploy the Worker and static assets together (`npm run build` then
   `wrangler deploy`, or `npm run deploy` after confirming the target Worker).
8. Run the booking/payment/security smoke tests in Section 4.
9. Monitor legacy traffic as described in Section 5.
10. After the monitoring window, manually switch `REQUIRE_SIGNED_PROXY` to
    `true` (or unset it) and re-run the smoke tests in strict mode.

## 4. Booking, payment, and security smoke tests

Use a controlled test account and a controlled test request only when ready to
create real service data; remove test data through the normal approved business
process, never by ad-hoc production SQL.

### 4.1 Customer booking and tracking

- Submit an anonymous booking through the deployed app/Worker: succeeds once,
  stores canonical `phone`, `problem`, `latitude`, `longitude` (not legacy
  aliases), derives no account ownership, and has `customer_user_id`/`customer_email`
  null.
- Submit a signed-in booking: succeeds, trigger derives verified
  `customer_user_id` and normalized `customer_email` from `auth.users` even if
  client-supplied ownership fields are sent.
- Confirm direct anon/authenticated booking `INSERT` against Supabase fails.
- Track the request by reference/token, read messages, and confirm another
  request token cannot read it.
- Send a customer message through `bo-api`: stored once, rate-limited, and
  readable only with the request token or admin/owner access.
- Upload one valid photo through `bo-api` with a valid Turnstile
  `photo_upload` token: stored in private `service-photos`, attached once to
  `photo_paths`; invalid/wrong-action/wrong-hostname/replayed tokens and direct
  storage uploads fail; over-five-photo append is rejected.

### 4.2 Account linking and portal

- Sign in with a verified email; claim the request whose token is stored on the
  device; confirm ownership links to the account and the request appears in
  account history.
- Attempt to claim a request already owned by another account: rejected
  (`PT409`/ownership error), no ownership change.
- Confirm exact normalized email matching only: no wildcard/underscore matching
  and no phone-only linking.
- Load account history/portal data: customers, non-draft quotations, invoices,
  and payments only for the signed-in account; another account's records are
  excluded; draft quotations and internal notes are excluded.
- Confirm unconfirmed accounts receive no portal data and cannot claim.

### 4.3 Power-Pilot admin operations and payments

- Admin opens the new request and updates permitted columns (`status`,
  `job_price`, `customer_notes`, `electrician_name`); disallowed columns
  (`photo_paths`, `phone`, ownership fields) remain blocked.
- Admin replies to customer chat and manages electrician location sharing;
  non-admin customers cannot write messages or locations.
- Admin creates a job from a request (assigned when technician set), updates
  job status (mirrors request status; completion disables location sharing),
  and duplicate/invalid operations are rejected.
- Admin saves a quotation/invoice; totals and line items persist.
- Admin saves a priced quotation/invoice with discount and tax: net unit
  prices, original prices, discount rate/amount, subtotal, tax, and total
  persist; editing creates a previous-state revision snapshot; customer
  reassignment is rejected; paid invoices and approved quotations cannot be
  edited through the priced save path.
- Admin converts a quotation to invoice or job; rejected/converted/empty
  quotations are rejected; converted invoice copies items and known pricing
  inputs. Newly approved quotations remain `approved`; legacy `sent`
  quotations still become `converted`. Duplicate invoice/job conversion is
  rejected, and historical converted quotations cannot receive new linked
  invoices/jobs.
- Admin records a partial payment (`payment_status = partial`) and a final
  payment (`payment_status = paid`); overpayment, cancelled-request payment,
  zero/negative payment, missing job price, and invalid payment method are
  rejected. Confirm the portal shows the recorded payment and parsed reference.
- Verify the portal/payment/document functions remain admin-only; a non-admin
  authenticated customer receives `42501` (including `bo_save_document_priced`).

### 4.4 Proxy and Turnstile negative checks

- Invalid `Origin` is rejected with `403`; malformed/partial proxy signature
  headers return `401` and never downgrade to legacy compatibility.
- Missing, invalid, expired, wrong-action, wrong-hostname, and replayed
  Turnstile tokens fail closed for booking (`booking`) and photo upload
  (`photo_upload`).
- Replayed `X-BO-Proxy-Nonce` and malformed proxy signatures are rejected.
- Rate-limit exhaustion returns `429` with `Retry-After`; missing
  `RATE_LIMIT_HMAC_SECRET` or unavailable rate-limit RPC returns `503`
  (fail closed).
- Direct Edge calls with malformed/partial proxy headers return `401`; legacy
  direct calls are accepted only when `REQUIRE_SIGNED_PROXY=false` and still
  enforce Turnstile, token, and rate-limit checks.
- No service-role key or secret appears in built frontend assets
  (`dist/`).

## 5. Compatibility monitoring before strict mode

During the initial compatibility rollout, `REQUIRE_SIGNED_PROXY=false` allows
already-installed app versions to keep calling the Edge Function directly.
Requests through the new Worker are still HMAC-verified. Only requests with no
`X-BO-Proxy-*` headers enter the legacy path; any partial or malformed proxy
header set returns `401` immediately and cannot downgrade.

Legacy requests that pass the shared legacy rate-limit check emit the
structured log event `bo-api legacy direct request` with the customer action.
Worker-signed traffic does not emit this event.

Before switching to strict mode:

1. Open Supabase Dashboard → Edge Functions → `bo-api` logs (or Logs Explorer)
   and filter for `bo-api legacy direct request`.
2. Count events by action (`submit-service-request`, `customer-messages`,
   `upload-request-photo`, `issue-access-token`, `claim-customer-request`,
   `customer-account`) over a period covering PWA caching and installed Android
   app update cycles.
3. Watch Edge `401`, `429`, and `503` responses, Worker `/api` traffic, and
   customer reports for direct-Edge failures.
4. Switch `REQUIRE_SIGNED_PROXY` to `true` (or unset) manually only after legacy
   events reach zero or an explicitly approved acceptable level for the whole
   monitoring window. There is no automatic expiry.
5. After switching, re-run the smoke tests in strict mode and monitor for an
   unexpected `401` spike. Restore exactly `false` manually only if rollback is
   required.

## 6. Rollback procedures

- **Worker/app release issue:** roll back the Cloudflare Worker deployment to
  the previous version (or redeploy the prior built assets). While compatibility
  mode is still open, the prior frontend can continue reaching the Edge Function
  directly. If strict mode is already enabled, restore
  `REQUIRE_SIGNED_PROXY=false` first while investigating.
- **Edge Function issue:** redeploy the previous known-good `bo-api` source and
  confirm secrets remain configured. If the updated Edge Function must be rolled
  back, the previous function did not depend on
  `bo_edge_claim_customer_request`; keep the database migration in place unless
  a forward corrective migration is approved.
- **Database migration issue:** migrations are forward-only. Do not revert or
  edit applied migrations, do not drop `private` tables or customer tables as a
  quick rollback, and do not repair migration history. Prepare and review a new
  forward corrective migration; restore from the approved backup/snapshot only
  under the approved disaster-recovery procedure. Do not overwrite or delete
  existing backup files.
- **Specific ordering for `20261220300000`:** do not remove/roll back
  `bo_edge_claim_customer_request` while the updated `bo-api` Edge Function is
  deployed. Roll back the Edge Function first if that RPC must be replaced.
- **Specific ordering for `20261220190000`:** do not re-run Power-Pilot
  `20261218090000` as a rollback; it re-opens direct client write paths.
- **Specific ordering for `20261221140000`:** deploy the migration before the
  updated Power-Pilot client that calls `bo_save_document_priced`. If the new
  client must be rolled back, the previous client remains compatible through
  the legacy `bo_save_document` RPC; do not drop pricing columns, triggers, or
  revision history as a rollback.
- **Turnstile outage:** verify `TURNSTILE_SECRET` and widget hostname
  configuration; the verifier fails closed. Do not bypass Turnstile by
  re-enabling direct client writes.

## 7. Final production release checklist

- [ ] Remote migration `20261218184425` read-only finding confirmed and accounted for (identified as `20261218184425_revoke_elevated_public_table_privileges.sql`).
- [ ] Production effective catalog and historical data exceptions inspected read-only; applied vs pending effects documented.
- [ ] Approved staging rehearsal target confirmed; existing schema-divergent staging not used for blind `supabase db push`.
- [ ] Approved database backup/snapshot and restore evidence confirmed before any migration.
- [ ] Pending Power-Pilot migrations (`20261217190000`, `20261218090000`) applied if missing.
- [ ] Customer-App migrations applied in exact order: `20261218190000` → `20261220190000` → `20261220200000` → `20261220300000`.
- [ ] Power-Pilot document migrations applied after Customer-App `20261220300000`: `20261221120000` → `20261221130000` → `20261221140000`.
- [ ] Post-migration database verification checks pass (functions, grants, policies, triggers, indexes, columns, private schema, storage bucket, document lifecycle/pricing behavior).
- [ ] No migration history repaired or marked applied; no `supabase db push` used without approved plan.
- [ ] Edge Function secrets configured: `EDGE_PROXY_SIGNING_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `TURNSTILE_SECRET`, service-role secret, `REQUIRE_SIGNED_PROXY=false`.
- [ ] Worker secrets configured: `SUPABASE_ANON_KEY`, `EDGE_PROXY_SIGNING_SECRET`; `wrangler.jsonc` vars confirmed.
- [ ] Frontend build variables configured: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITEKEY`, `VITE_BO_API_URL`.
- [ ] Turnstile widget hostname allowlist and `TURNSTILE_HOSTNAMES` consistent; CORS lists identical.
- [ ] Updated `bo-api` deployed after `20261220300000`; updated Power-Pilot client deployed after `20261221140000`; Worker/app built and deployed together.
- [ ] Booking, tracking, messaging, photo upload, claim/portal, admin job/quotation/priced-document/payment smoke tests pass.
- [ ] Proxy/Turnstile/rate-limit negative checks pass.
- [ ] No service-role or signing secrets in frontend build or source control.
- [ ] Legacy monitoring window reviewed; strict mode enabled manually only after approval.
- [ ] Strict-mode smoke tests pass; rollback procedure understood and monitored.
- [ ] Local validation evidence recorded (Section 8) and any remaining hosted-runtime validation performed on staging.

## 8. Current local validation status and blockers

### Verified locally

Local validation completed (no remote writes, no production secrets changed):

- Customer-App `npm test`: 72 passing, 0 failing.
- Customer-App `npm run lint`: passes with 0 errors and 6 pre-existing React
  warnings.
- Customer-App `npm run build`: succeeds (TypeScript build + Vite PWA build).
- `npx --yes deno check supabase/functions/bo-api/index.ts`: passes.
- `node --check scripts/local-db-harness.mjs`: passes.
- Fresh disposable database `bo_payment_operation_20261221` on isolated local
  PostgreSQL 19 at port `55434` (server stopped afterward; existing
  `bo_local_harness` on port `55432` not reset or modified):
  - All 29 standard migrations applied in dependency order, plus the retirement
    draft loaded separately after legacy-wrapper testing.
  - All 8 Customer-App SQL suites passed: `00-helpers.sql`,
    `01-catalog-postflight.sql`, `02-rls-direct-write.sql`,
    `03-ownership-trigger.sql`, `04-claim-and-portal.sql`,
    `05-admin-operations.sql`, `06-edge-primitives.sql`, and
    `07-business-structure.sql`.
  - All 4 real concurrency checks passed (atomic claim serialization, no
    payment overpayment, same-operation retry serialization, five-photo cap
    under concurrent append).
  - All 7 Power-Pilot SQL suites passed: `document-priced-workflow.sql`,
    `document-workflow.sql`, `document-integrity.sql`, and
    `quotation-lifecycle.sql`, `payment-legacy-compatibility.sql`,
    `payment-operation-idempotency.sql`, and `payment-retirement.sql`.
  - Bridge migration reapply and legacy wrapper coverage before gated retirement
    passed.
- Power-Pilot `npm test`: 19/19 passing; `npm run typecheck` passes;
  `npm run lint` passes with 0 errors and 2 existing warnings; `npm run build`
  passes.
- Power-Pilot checkpoint is committed locally and has not been pushed; excluded
  Customer-App temporary metadata and source backups remain uncommitted.

### Verified on staging

- No staging migration, deployment, or hosted runtime test was performed.
- Current read-only inspection confirms staging `lmvxwdienyzdkrghoumd` is
  schema-divergent and not an approved rehearsal target (Section 2.1). Detailed
  current catalog findings are recorded in
  `docs/MIGRATION_RECONCILIATION.md` Section 3. Backup/PITR status was not
  returned by project metadata and needs owner confirmation.

### Verified on production

- Current read-only migration/catalog inspection confirms missing production
  prerequisites, existing portal RPC security mode, direct-write policy/grant
  surfaces, and the invoice-link preflight counts that were possible with the
  current schema. Full policy/grant/function/trigger and historical-data
  verification remains pending; see `docs/MIGRATION_RECONCILIATION.md` Section 3.
- No production DDL, migration, Edge Function, Worker, secret, or setting was
  changed. Backup/restore evidence, Cloudflare Worker source equivalence, and
  hosted runtime behavior remain unverified.

### Not yet verified

- Approved staging rehearsal target, staging schema reconciliation, and hosted
  Auth/Storage/PostgREST/Edge/Worker/Turnstile/CORS smoke tests.
- Production effective catalog comparison and historical document/link data
  checks before migration.
- Backup availability, tested restoration, and approved recovery procedure.
- Production migration application and release approval.
- Power-Pilot priced-save and revision-preview behavior in a hosted browser
  runtime (local RPC/SQL and JS pricing tests pass).

### Remaining blockers before production deployment

1. Verified backup/snapshot availability and tested restore procedure are not
   confirmed; staging also has no physical backups listed and PITR disabled.
2. No approved staging rehearsal target exists; existing staging is
   schema-divergent and unsafe for blind `supabase db push`.
3. Production effective catalog and historical data exceptions have not been
   fully verified read-only against the approved migration plan.
4. Hosted runtime smoke tests and deployment approval have not been completed.
   No production migrations, Edge Functions, Worker, secrets, or settings have
   been changed; deployment requires human approval and the exact sequence in
   Section 3.
