# Turnstile deployment

The customer app uses a public Turnstile sitekey in the frontend and verifies every token in the `bo-api` Edge Function. Tokens are scoped by action and hostname and must not be reused.

## Widget configuration

The managed widget must allow all supported customer-app hosts:

- `bradley-electrical.bradleyodindo.workers.dev` (production web/PWA)
- `bradley-electrical-customer.bradleyodindo.workers.dev` (legacy web/Worker origin)
- `app.boelectrical` (Capacitor Android)

`https://localhost`, `capacitor://localhost`, and local Vite origins are development/legacy CORS compatibility origins only. Do not add `localhost` or `capacitor://localhost` to production Turnstile hostnames or the production widget allowlist. Use Cloudflare Turnstile test keys for local development.

The public sitekey is configured as `VITE_TURNSTILE_SITEKEY` in the production frontend build. It is safe to publish. Do not put the widget secret in frontend variables, source control, logs, or chat.

## Supabase Edge Function secret

Before deploying the Turnstile-enabled `bo-api`, rotate the widget secret in Cloudflare and set the newly issued value as the Supabase Edge Function secret `TURNSTILE_SECRET`. Use the Supabase Dashboard's Edge Function Secrets page or the approved secret manager. Never print, send through chat, or commit the secret.

The verifier fails closed when this secret is missing. The production hostname allowlist is:

```text
bradley-electrical.bradleyodindo.workers.dev,app.boelectrical,bradley-electrical-customer.bradleyodindo.workers.dev
```

The Edge Function default uses these three hosts. If `TURNSTILE_HOSTNAMES` is set explicitly in production, use the same comma-separated list. Values are compared exactly after lowercasing; wildcards are not supported. Keep the Cloudflare managed widget hostname allowlist and `TURNSTILE_HOSTNAMES` in sync when deployment hostnames change.

## Challenge actions

- Booking creation requires action `booking`.
- A batched request photo upload requires action `photo_upload`.
- Customer messages continue to use the request access token and are not Turnstile-gated.

The database migrations remove direct client insert and photo-write grants/policies, so requests and photos must go through `bo-api`. Apply the migration order in `docs/PRODUCTION_RELEASE_CHECKLIST.md` Section 2.2 (Power-Pilot `20261217190000` and `20261218090000`, then Customer-App `20261218190000`, `20261220190000`, `20261220200000`, `20261220300000`, then Power-Pilot `20261221120000`, `20261221130000`, `20261221140000`) after read-only production verification and approval; remote migration `20261218184425` has been identified read-only as `20261218184425_revoke_elevated_public_table_privileges.sql` and must be accounted for. Do not re-run Power-Pilot `20261218090000` after Customer-App `20261220190000`.

## Local verification

The local PostgreSQL harness applies all migrations in dependency order and runs real SQL/concurrency suites, including rate-limit/nonce/photo-append primitives and direct-write denials:

```powershell
$env:Path = 'C:\Program Files\PostgreSQL\19\bin;' + $env:Path
node scripts/local-db-harness.mjs
npm test
npm run lint
npm run build
npx --yes deno check supabase/functions/bo-api/index.ts
```

The harness is local-only (isolated PostgreSQL 19 cluster, Supabase-compatible stubs) and does not replace hosted Turnstile/Edge smoke tests on an approved staging validation window. See `docs/PRODUCTION_RELEASE_CHECKLIST.md` and `docs/MIGRATION_RECONCILIATION.md` for deployment order, verification commands, blockers, and rollback.

## Release checks

Before production release, apply the migration on an approved Supabase development branch and verify:

1. A valid booking token creates one request.
2. Missing, invalid, wrong-action, wrong-hostname, expired, and replayed booking tokens do not create a request.
3. A valid photo token uploads a batch and appends every path once.
4. Missing, invalid, wrong-action, wrong-hostname, expired, and replayed photo tokens do not upload files.
5. Failed attachment persistence cleans up uploaded objects; parallel uploads preserve all paths and enforce the five-photo cap.
6. Direct anon/authenticated booking, photo-path update, message insert, location mutation, and storage upload attempts are denied.
7. A non-admin authenticated user cannot execute admin payment/quotation/job RPCs; an admin can complete the booking-to-payment smoke test in `docs/PRODUCTION_RELEASE_CHECKLIST.md` Section 4.

Do not merge the schema migration or deploy the new `bo-api` until these checks pass on the development branch and `TURNSTILE_SECRET` is configured. Customer CI runs `deno check` for the Edge Function.
