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

During the transition, set the Supabase Edge Function variable REQUIRE_SIGNED_PROXY=false. The default is strict mode, so an unset value rejects unsigned requests.

## 2. Apply database prerequisites

Review and apply supabase/migrations/20261218190000_production_edge_api_prerequisites.sql to the production project before enabling the updated API. It creates private nonce and rate-limit storage and the service-role-only customer photo append RPC. It does not update existing customer rows.

Verify the three RPCs exist and that only the service role can execute them.

## 3. Deploy the Edge Function in compatibility mode

Deploy the updated bo-api source while REQUIRE_SIGNED_PROXY=false.

This temporary mode allows already-installed app versions to keep calling the current Edge Function directly. Requests coming through the new Worker are still HMAC-verified even while compatibility mode is enabled. Direct requests use the Cloudflare-provided CF-Connecting-IP for persistent rate limiting; if that trusted IP is missing, the request fails closed.

## 4. Deploy the Worker and customer app

Deploy the updated production Wrangler Worker and Vite assets together. The frontend now calls the same production Worker hostname under /api; the Worker forwards the six allowed customer operations to Supabase and signs each request.

After deployment, test with a controlled customer account and request:
- Submit a booking, including a signed-in booking.
- Track the request and send/read messages.
- Link the request to the signed-in account and load account history.
- Upload one valid photo and verify it remains in the private bucket.
- Check invalid origin, malformed signature, replayed nonce and rate-limit behavior.

Use a controlled test request and remove it through the normal approved business process; do not create fake customer data casually.

## 5. Enforce signed proxy requests

Only after the Worker-backed app is deployed and installed/cached clients have had time to update, change REQUIRE_SIGNED_PROXY=true.

This disables the temporary direct-request compatibility path. Keep it false while older installed versions still need direct access. Do not switch to strict mode solely because the web page has been deployed; installed PWAs can retain older cached JavaScript.

## Rollback notes

If the Worker/app release has a problem while the compatibility window is still open, the prior frontend can continue to reach the Edge Function directly. If strict mode has already been enabled, restore REQUIRE_SIGNED_PROXY=false first while investigating. Do not revert database migrations or remove private tables as a quick rollback.

## Current status

The code and migration are prepared on the production PR branch only. No production secrets, migration, Edge Function or Worker deployment have been changed by this PR.
