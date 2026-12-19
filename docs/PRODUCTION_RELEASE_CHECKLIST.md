# Production Customer-App Release Checklist

This checklist is for the production signed API proxy release. Do not execute the deployment steps until the release is approved.

## 1. Prepare secrets

Generate two independent random values locally in PowerShell. Do not paste either value into ChatGPT, GitHub, source files or .env files.

~~~powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$proxySecret = [Convert]::ToBase64String($bytes)
$proxySecret
~~~

Use a second fresh 32-byte value for the rate-limit secret:

~~~powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$rateLimitSecret = [Convert]::ToBase64String($bytes)
$rateLimitSecret
~~~

Configure these values only in the relevant provider dashboards/CLI prompts:

| Location | Secret name | Value |
| --- | --- | --- |
| Cloudflare Worker | SUPABASE_ANON_KEY | Production public Supabase anon/publishable key |
| Cloudflare Worker | EDGE_PROXY_SIGNING_SECRET | The proxy secret generated above |
| Supabase Edge Functions | EDGE_PROXY_SIGNING_SECRET | The exact same proxy secret |
| Supabase Edge Functions | RATE_LIMIT_HMAC_SECRET | The separate rate-limit secret |

The proxy secret must match between Worker and Supabase. The rate-limit secret must be different. Keep the existing Supabase server/service-role and Turnstile secrets configured; never put them in frontend variables.

During the transition, set the Supabase Edge Function variable `REQUIRE_SIGNED_PROXY` to exactly `false` (lowercase, no surrounding whitespace). Only that exact value enables legacy compatibility; unset, `true`, `FALSE`, or any malformed value keeps strict mode and rejects unsigned requests. There is no automatic expiry: compatibility remains enabled until an operator explicitly changes the variable.

## 2. Apply database prerequisites

Review and apply supabase/migrations/20261218190000_production_edge_api_prerequisites.sql to the production project before enabling the updated API. It creates private nonce and rate-limit storage and the service-role-only customer photo append RPC. It replaces obsolete private rate-limit scopes and may clear obsolete private rate-limit counters; it does not update existing customer rows.

At PR preparation, a read-only `supabase migration list --remote=spnhijwecvqpjaobnsrg` check showed `20261218190000` had not been applied in production, so this migration is retained as the migration to apply. Re-check production migration history with read-only access immediately before applying. If a target environment already applied it, do not rely on an in-place edit of the old migration; ship a separate follow-up migration for the scope constraint and RPC validation.

Verify the three RPCs exist and that only the service role can execute them.

## 3. Deploy the Edge Function in compatibility mode

Deploy the updated bo-api source while `REQUIRE_SIGNED_PROXY=false`.

This temporary mode allows already-installed app versions to keep calling the current Edge Function directly. Requests coming through the new Worker are still HMAC-verified even while compatibility mode is enabled. Only requests with no `X-BO-Proxy-*` headers enter the legacy path. Any partial or malformed proxy header set returns `401` immediately and cannot downgrade to legacy compatibility.

Direct legacy requests do not trust client-supplied IP headers such as CF-Connecting-IP, X-Real-IP or X-Forwarded-For. They use a bounded shared legacy bucket plus server-verified subjects where available (verified request credentials or verified Supabase user IDs), and existing Turnstile/credential checks remain enforced. Compatibility has no automatic expiry; it must be changed manually.

### Monitoring legacy traffic before strict mode

Legacy requests that pass the shared legacy rate-limit check emit a structured log event, `bo-api legacy direct request`, with the customer action. Worker-signed traffic does not emit this event, and malformed/partial proxy-header requests are rejected before the legacy branch, so the event is specific to accepted legacy-path traffic.

Before switching to strict mode:

1. Open Supabase Dashboard -> Edge Functions -> `bo-api` logs (or Logs Explorer) and filter for `bo-api legacy direct request`.
2. Count events by action (`submit-service-request`, `customer-messages`, `upload-request-photo`, `issue-access-token`, `claim-customer-request`, `customer-account`) and track the trend over a period that covers PWA caching and installed Android app update cycles.
3. Also watch Edge `401`, `429`, and `503` responses, Worker `/api` traffic, and customer reports for direct-Edge failures.
4. Switch to strict mode manually only after legacy events have reached zero or an explicitly approved acceptable level for the whole monitoring window. Do not wait for an automatic expiry; none exists.

## 4. Deploy the Worker and customer app

Deploy the updated production Wrangler Worker and Vite assets together. The frontend now calls the same production Worker hostname under /api; the Worker forwards the six allowed customer operations to Supabase and signs each request.

Allowed origins must remain identical in `wrangler.jsonc` (`vars.ALLOWED_ORIGINS`) and `supabase/functions/bo-api/index.ts` (`ALLOWED_ORIGINS`). The intended list is:

- Production app/Worker origin: `https://bradley-electrical.bradleyodindo.workers.dev`
- Legacy app/Worker origin: `https://bradley-electrical-customer.bradleyodindo.workers.dev`
- Capacitor origins: `https://app.boelectrical`, `https://localhost`, `capacitor://localhost`
- Local development origins: `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173`

Do not introduce wildcard origins. If a custom production domain is added, update both files and redeploy both the Worker and Edge Function.

After deployment, test with a controlled customer account and request:
- Submit a booking, including a signed-in booking.
- Track the request and send/read messages.
- Link the request to the signed-in account and load account history.
- Upload one valid photo and verify it remains in the private bucket.
- Check invalid origin, malformed signature, replayed nonce and rate-limit behavior.

Use a controlled test request and remove it through the normal approved business process; do not create fake customer data casually.

## 5. Enforce signed proxy requests

Only after the Worker-backed app is deployed and installed/cached clients have had time to update, manually change `REQUIRE_SIGNED_PROXY` to `true` (or unset it, which also defaults to strict mode). Confirm the legacy monitoring window above shows no unexpected legacy traffic.

This disables the temporary direct-request compatibility path. Keep it `false` while older installed versions still need direct access. Do not switch to strict mode solely because the web page has been deployed; installed PWAs can retain older cached JavaScript. After the switch, monitor for an unexpected `401` spike and restore exactly `false` manually if rollback is required.

## Rollback notes

If the Worker/app release has a problem while the compatibility window is still open, the prior frontend can continue to reach the Edge Function directly. If strict mode has already been enabled, restore REQUIRE_SIGNED_PROXY=false first while investigating. Do not revert database migrations or remove private tables as a quick rollback.

## Current status

The code and migration are prepared on the production PR branch only. A read-only production migration history check on 2026-12-19 showed migration `20261218190000` is not applied. No production secrets, migration, Edge Function or Worker deployment have been changed by this PR.
