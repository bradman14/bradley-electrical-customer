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
- `supabase/migrations/` - database migrations for customer/admin integration.
- `supabase/functions/` - Supabase Edge Functions (`bo-api` handles private photo uploads and customer messages).
- `android/` — Capacitor Android application.
- `wrangler.jsonc` — Cloudflare Worker deployment configuration.
- `server/` — legacy Express API; the static Worker deployment does not run it.

### Database migration order

The shared Supabase project is governed by migrations from both repositories.
The dependency-ordered fresh/rehearsal sequence contains 29 standard migrations
(13 Customer-App and 16 Power-Pilot). The expected production pending order is:

1. Power-Pilot `20261217190000_admin_request_contract_hardening.sql` (if missing)
2. Power-Pilot `20261218090000_customer_portal_and_booking_integrity.sql` (if missing)
3. Customer-App `20261218190000_production_edge_api_prerequisites.sql`
4. Customer-App `20261220190000_reconcile_direct_write_security.sql`
5. Customer-App `20261220200000_preserve_service_role_booking_ownership.sql`
6. Customer-App `20261220300000_harden_customer_request_claim.sql`
7. Power-Pilot `20261221120000_invoice_quotation_integrity.sql`
8. Power-Pilot `20261221130000_quotation_downstream_lifecycle.sql`
9. Power-Pilot `20261221140000_document_pricing_history.sql`
10. Power-Pilot `20261221150000_payment_operation_idempotency.sql` (bridge; keeps the legacy six-argument RPC as a ledger-backed wrapper)

Deploy the updated Power-Pilot client after step 10, then verify the seven-
argument RPC is in use and no legacy six-argument calls remain for the agreed
observation window. Only after approval, promote the draft at
`Power-Pilot/supabase/release-gated/retire_legacy_payment_rpc.draft.sql` into a
newly timestamped file under `supabase/migrations/`. The draft is outside the
standard migration directory, so migration commands cannot discover it.

Do not replay the early local-only bootstrap migrations (`20261205082125`,
`20261205082804`, `20261205082815`), do not re-run Power-Pilot `20261218090000`
after Customer-App `20261220190000`, and do not use blind `supabase db push`
against schema-divergent staging. Apply remote migrations only after read-only
verification and explicit approval. The canonical corrective migration
`Power-Pilot/supabase/migrations/20261218090000_customer_portal_and_booking_integrity.sql`
is idempotent and requires the earlier tables and number sequences to exist.
Remote migration `20261218184425` has been identified read-only as
`20261218184425_revoke_elevated_public_table_privileges.sql` and must be
accounted for in the approved plan. See `docs/MIGRATION_RECONCILIATION.md` for
the full 29-migration order, dependencies, read-only verification queries, and
local rehearsal results, and `docs/CUSTOMER_PORTAL_AUTH_SETUP.md` for the portal
security model and `bo-api` origin configuration.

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
