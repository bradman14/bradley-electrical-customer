# Staging bo-api package

This package contains the current local Edge Function source and its shared TypeScript modules. It does not contain credentials or environment-variable values.

## Runtime configuration

- Project ref: `lmvxwdienyzdkrghoumd`
- Supabase JS dependency: `npm:@supabase/supabase-js@2.119.0`
- JWT verification: disabled at the Supabase gateway; the function enforces signed Worker proxy requests and a temporary legacy compatibility path. Keep the signing secret configured in Supabase and Cloudflare.
- Required project secrets: `SUPABASE_URL` and one supported server key (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, or `SUPABASE_SECRET_KEYS`). Booking/photo and Worker proxy flows also require `TURNSTILE_SECRET` and `EDGE_PROXY_SIGNING_SECRET`. No secret values are part of this package.

## Deploy after approval only

From this package root, the intended command is:

```powershell
supabase functions deploy bo-api --project-ref lmvxwdienyzdkrghoumd
```

This command has not been run. Before deployment, verify the required project secrets without printing values, review this manifest and the source diff, confirm Worker signing-secret parity, and obtain separate staging deployment approval.
