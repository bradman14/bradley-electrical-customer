# B.O Electrical Solutions — Customer App

The public-facing B.O Electrical Solutions customer application. It lets customers
browse services, submit service requests, track progress, share messages with the
business, and view an assigned electrician's location when sharing is enabled.

The private **B.O Power Pilot** application is the separate admin workspace. The
Customer App does not contain an admin dashboard.

## How the apps connect

Both applications use the same Supabase project.

- New bookings are stored in `public.service_requests`.
- Power Pilot reads those requests in its **Service Requests** module.
- A database trigger creates or updates the matching customer directory record.
- Admin status and electrician assignment changes are reflected in the customer's
  tracking screen.
- Customer messages are stored in `public.request_messages`; replies sent from
  Power Pilot appear in the customer's **Messages** screen.
- Power Pilot can share the current device GPS location for a linked job. The
  customer sees it on the tracking map while sharing is enabled.
- Customer request access is protected by a per-request random token. The token
  is sent in a custom request header and checked by Supabase Row Level Security.
  A request UUID alone does not grant customer access.

## Project layout

- `src/` — Vite, React and TypeScript customer application.
- `src/screens/` — home, services, booking, tracking and messaging screens.
- `supabase/migrations/` — database migrations for customer/admin integration.
- `supabase/functions/` — Supabase Edge Functions.
- `android/` — Capacitor Android application.
- `wrangler.jsonc` — Cloudflare Worker deployment configuration.
- `server/` — legacy Express API; the static Worker deployment does not run it.

## Environment configuration

Copy `.env.example` to `.env` for local development and set:

- `VITE_SUPABASE_URL` — the shared Supabase project URL.
- `VITE_SUPABASE_ANON_KEY` — the public anon/publishable key for that project.

Never place a Supabase service-role or secret key in a `VITE_` variable or in
browser code. Keep `.env` out of Git. Configure the same two Vite variables in
the environment used to build the production Worker.

## Commands

```sh
npm ci
npm run dev
npm run lint
npm run build
npm run deploy
npm run build:android
```

`npm run deploy` builds `dist/` and deploys it with Wrangler to the Worker named
in `wrangler.jsonc`. Confirm the target Worker and build environment before
deploying. The private Power Pilot application is deployed separately.

For Android, `npm run build:android` builds the web app and syncs it into
Capacitor. Keep Android signing credentials and generated keystores private.
Customer App deployment update
