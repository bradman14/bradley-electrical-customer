# Turnstile deployment

The customer app uses a public Turnstile sitekey in the frontend and verifies every token in the `bo-api` Edge Function. Tokens are scoped by action and hostname and must not be reused.

## Widget configuration

The managed widget must allow both customer-app hosts:

- `bradley-electrical.bradleyodindo.workers.dev`
- `app.boelectrical` (Capacitor Android)

The public sitekey is configured as `VITE_TURNSTILE_SITEKEY` in the production frontend build. It is safe to publish. Do not put the widget secret in frontend variables, source control, logs, or chat.

## Supabase Edge Function secret

Before deploying the Turnstile-enabled `bo-api`, rotate the widget secret in Cloudflare and set the newly issued value as the Supabase Edge Function secret `TURNSTILE_SECRET`. Use the Supabase Dashboard's Edge Function Secrets page or the approved secret manager. Never send the value through chat or commit it.

The verifier fails closed when this secret is missing. The hostname allowlist defaults to the two hosts above; set `TURNSTILE_HOSTNAMES` only when deployment hostnames change. Values are comma-separated and compared exactly after lowercasing.

## Challenge actions

- Booking creation requires action `booking`.
- A batched request photo upload requires action `photo_upload`.
- Customer messages continue to use the request access token and are not Turnstile-gated.

The database migration removes direct client insert and photo-write grants/policies, so requests and photos must go through `bo-api`.

## Release checks

Before production release, apply the migration on an approved Supabase development branch and verify:

1. A valid booking token creates one request.
2. Missing, invalid, wrong-action, wrong-hostname, expired, and replayed booking tokens do not create a request.
3. A valid photo token uploads a batch and appends every path once.
4. Missing, invalid, wrong-action, wrong-hostname, expired, and replayed photo tokens do not upload files.
5. Failed attachment persistence cleans up uploaded objects; parallel uploads preserve all paths and enforce the five-photo cap.

Do not merge the schema migration or deploy the new `bo-api` until these checks pass on the development branch and `TURNSTILE_SECRET` is configured. Customer CI also runs `deno check` for the Edge Function.
