# Staging configuration parity checklist

Record each check as pass/fail without copying or printing any secret value.

## Supabase Edge Function

- [ ] Target project ref is `lmvxwdienyzdkrghoumd`.
- [ ] `verify_jwt = false` matches the package config; function-level request validation remains enabled.
- [ ] Secret names present: `EDGE_PROXY_SIGNING_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `TURNSTILE_SECRET`, and one supported server key: `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, or `SUPABASE_SECRET_KEYS`.
- [ ] Runtime variable `REQUIRE_SIGNED_PROXY` is explicitly reviewed for the compatibility/strict rollout stage.
- [ ] If set, `TURNSTILE_HOSTNAMES` matches the approved staging hostname list.
- [ ] `SUPABASE_URL` resolves to this staging project; no value is copied here.

## Cloudflare Worker and Customer-App build

- [ ] Worker staging name/account/route are positively confirmed. Current `wrangler.jsonc` targets production and must not be used for staging.
- [ ] Staging Worker has secrets `SUPABASE_ANON_KEY` and `EDGE_PROXY_SIGNING_SECRET`; signing secret parity with Edge is confirmed by secure metadata/check only.
- [ ] Worker vars `SUPABASE_URL` and `ALLOWED_ORIGINS` are staging-specific and contain no wildcard origin.
- [ ] Build variables set in the release environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITEKEY`, `VITE_BO_API_URL`; optional `VITE_ANDROID_APK_URL` is blank unless an approved signed release exists.
- [ ] No service-role, Edge secret, or signing secret is present in a `VITE_*` variable or browser bundle.

## Commands (separate approval required)

Edge deploy, from this package root:

```powershell
supabase functions deploy bo-api --project-ref lmvxwdienyzdkrghoumd
```

Worker deploy, only after a staging Wrangler config is supplied and target-checked:

```powershell
npm.cmd run build
npx wrangler deploy --config wrangler.staging.jsonc
```

The staging Wrangler config/target is not present or verified. No deploy command has been run.
