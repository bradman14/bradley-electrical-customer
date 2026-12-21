# B.O Customer Portal — Authentication Setup

The customer app now supports passwordless email sign-in. Customers receive a 6-digit one-time email code, then use the same account on another device.

## 1. Configure the email verification template

In Supabase Dashboard, open **Authentication → Email Templates → Magic Link**.

The customer app uses a 6-digit email code. Update the Magic Link template so it displays `{{ .Token }}`, for example:

```html
<h2>Your B.O Electrical sign-in code</h2>
<p>Enter this 6-digit code in the customer app to securely sign in:</p>
<h1>{{ .Token }}</h1>
<p>If you did not request this code, you can ignore this email.</p>
```

Keep the code as plain text in the template; do not replace it with a confirmation URL. The app verifies the code with Supabase Auth.

## 2. Configure email delivery before public launch

Supabase's built-in SMTP is for testing and only sends to addresses authorized on the Supabase organization team. It is not suitable for real customers.

Configure a custom SMTP provider under **Authentication → SMTP Settings** before inviting customers. Use a verified sender/domain and keep SMTP credentials in Supabase settings only; never add them to the Vite frontend or GitHub source.

## 3. Test the sign-in flow

1. Open the customer app and choose **Account**.
2. Enter an email address you can access.
3. Request the secure sign-in code.
4. Copy the 6-digit code from the email and enter it in the app.
5. Confirm the account shows as signed in.
6. Submit a test booking while signed in, then open the same app on another device and sign in with the same email. The booking should appear in the account history.

Use a test booking only when you are ready to create a real service request; do not create fake production requests.

## 4. What gets linked

- New bookings made while signed in are attached to that authenticated account.
- The private request token already stored on the current device can link that one existing request after sign-in.
- Existing customer records and their quotations/invoices are linked only when their saved email exactly matches the verified sign-in email.
- Older anonymous requests that are not on the current device, or customer records without a matching email, are not automatically claimed by phone number. This avoids exposing another person's records.

## 5. Deploy the customer app

After the email template and SMTP settings are ready, deploy the latest `main` branch using the project's existing Wrangler deployment workflow:

```powershell
npm install
npm run deploy
```

Run this from the customer app project folder. Do not place Supabase service-role or secret keys in frontend environment variables. The app uses only the public publishable/anon key.

## Portal data and database requirements

The portal exposes only customer-facing document fields. Draft quotations and internal business notes are excluded. Customer ownership is enforced in the database; the frontend does not identify customers by phone number alone.

Apply the canonical corrective migration from the `Power-Pilot` repository after the existing Power-Pilot admin and Customer-App integration migrations:

- `Power-Pilot/supabase/migrations/20261218090000_customer_portal_and_booking_integrity.sql`

Do not create a second divergent copy of this migration in `Customer-App`. It is idempotent and adds the portal RPCs (`bo_claim_customer_records`, `bo_claim_request`, `bo_customer_portal_data`), the booking ownership trigger, the authenticated owner SELECT policy, the restored location/message grants, and the hardened payment/quotation RPCs. It fails clearly if prerequisite tables or sequences are missing rather than applying partially.

Customer-App migrations `20261218190000`, `20261220190000`, `20261220200000`, and `20261220300000` then add Edge prerequisites, close direct customer writes (including DELETE and legacy message inserts), preserve verified service-role booking ownership, and add the service-role-only `bo_edge_claim_customer_request` RPC used by the `bo-api` claim endpoint. `20261220300000` also tightens the authenticated `bo_claim_request(uuid)` RPC with the same cross-account `customer_id` guard, so a request linked to another account's customer record cannot be claimed through a known access token. The three public portal RPCs are `SECURITY DEFINER`, so `authenticated` does not need `USAGE` on schema `private` after Power-Pilot `20261218090000`; the Customer-App migrations assert that final security mode and revoke client schema access.

The required order is:

1. Power-Pilot `20261217190000_admin_request_contract_hardening.sql` (if missing)
2. Power-Pilot `20261218090000_customer_portal_and_booking_integrity.sql` (if missing)
3. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
4. Customer-App `20261220190000_reconcile_direct_write_security.sql`
5. Customer-App `20261220200000_preserve_service_role_booking_ownership.sql`
6. Customer-App `20261220300000_harden_customer_request_claim.sql`
7. Power-Pilot `20261221120000_invoice_quotation_integrity.sql`
8. Power-Pilot `20261221130000_quotation_downstream_lifecycle.sql`
9. Power-Pilot `20261221140000_document_pricing_history.sql`

Do not re-run Power-Pilot `20261218090000` after `20261220190000`. See `docs/MIGRATION_RECONCILIATION.md` for the shared history, the read-only finding for remote migration `20261218184425` (identified as `20261218184425_revoke_elevated_public_table_privileges.sql`), read-only verification queries, and the reproducible local migration harness.

Behavior to expect after it is applied:

- New bookings submitted while signed in are automatically assigned `customer_user_id` and a `customer_email` from the verified Supabase Auth account by a database trigger. Client-supplied ownership fields are ignored; anonymous bookings have those fields cleared.
- A signed-in customer can link the single existing request whose private access token is already stored on their device. Direct portal calls send the token in the `bo_access_token` header for `bo_claim_request` and RLS; the Customer-App account flow sends it to `bo-api`, which passes it to the service-role-only `bo_edge_claim_customer_request` RPC. Both paths check the token, confirmed email, and existing owner, and both reject a request whose linked customer record belongs to another account.
- Customer records are linked only by a matching verified email (or by a newly created record from a signed-in booking). Phone matching never grants account portal access.
- The public booking/tracking/chat screens keep using the anon role plus the per-request token header; signed-in portal views use the authenticated role.
- The `bo-api` Edge Function and Cloudflare Worker share the same explicit CORS origin list: production Worker (`https://bradley-electrical.bradleyodindo.workers.dev`), legacy Worker (`https://bradley-electrical-customer.bradleyodindo.workers.dev`), Capacitor native origins (`https://app.boelectrical`, `https://localhost`, `capacitor://localhost`) and local Vite development origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173`). Wildcard origins are not allowed. If a custom production domain is added, update `ALLOWED_ORIGINS` in both `wrangler.jsonc` and `supabase/functions/bo-api/index.ts`, then redeploy both the Worker and the Edge Function.

## Local verification

The repository includes a reproducible local PostgreSQL harness that applies all 29 standard Power-Pilot and Customer-App migrations in dependency order and runs real SQL/concurrency suites covering ownership triggers, claim/portal isolation, admin operations, direct-write denials, storage access, rate limits, nonces, and photo limits. The payment bridge is exercised with an older six-argument client before the outside-directory gated retirement draft is loaded separately. Power-Pilot document and payment SQL suites are run against the same fresh local database:

```powershell
$env:Path = 'C:\Program Files\PostgreSQL\19\bin;' + $env:Path
node scripts/local-db-harness.mjs
npm test
npm run lint
npm run build
npx --yes deno check supabase/functions/bo-api/index.ts
```

The harness is local-only and never connects to Supabase. Hosted Auth/Storage/PostgREST/Edge smoke tests and the production blockers (production catalog/data verification, backup/restore evidence, and an approved staging rehearsal target; existing staging is schema-divergent) are documented in `docs/PRODUCTION_RELEASE_CHECKLIST.md` and `docs/MIGRATION_RECONCILIATION.md`. Remote migration `20261218184425` has been identified read-only as `revoke_elevated_public_table_privileges` and must be accounted for in the approved plan.
