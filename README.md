# B.O Electrical Solutions

Customer website and Android application for B.O Electrical Solutions, with a
Supabase-backed admin dashboard.

## Application layout

- `src/` contains the Vite, React and TypeScript application.
- `/admin` is the authenticated business dashboard. It reads and updates the
  existing Supabase records, including requests, payments and expenses.
- `supabase/functions/` contains the health, service-request and legacy photo
  upload Edge Functions.
- `android/` is the Capacitor Android application.
- `wrangler.jsonc` deploys the built static website to Cloudflare Workers.
- `server/` is a separate legacy Express API. The root Cloudflare deployment
  does not run it.

The customer form now reviews the entered details before opening a prefilled
WhatsApp message. The customer must press **Send** in WhatsApp. Clicking
**Continue to WhatsApp** also makes a best-effort entry in the existing
`service_requests` table for the admin dashboard; failure to log that entry
does not block WhatsApp.

## Local configuration

Create `.env` from `.env.example` and configure these Vite variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (a public publishable key only)
- `VITE_ADMIN_USER_ID`
- `VITE_API_URL` (Supabase Functions base URL; defaults to the configured
  project URL's `/functions/v1` endpoint)

Never put a Supabase service-role or secret key in a `VITE_` variable. The
admin dashboard depends on the existing Supabase tables, authentication and
`record_job_payment` database function. Their schema and Row Level Security
policies are managed in Supabase and are not defined in this repository.

## Commands

```sh
npm run dev
npm run lint
npm run build
npm run deploy
npm run build:android
```

`npm run deploy` builds `dist/` and deploys it using Wrangler. Configure the
Vite variables in the environment used for the production build and authenticate
Wrangler before deployment.

For Android, `npm run build:android` builds the site and syncs it into
Capacitor. Before building a release, run
`.\scripts\setup-android-signing.ps1` in an interactive PowerShell window.
It prompts for a keystore password without echoing it, creates a new key only
if one does not already exist, and stores the signing settings in your
user-level `.gradle\gradle.properties`. Keep a secure backup of the generated
keystore; it is required to sign future updates. Never commit the keystore or
local signing properties.

With the signing key configured, build a release APK and Play Store bundle from
`android/` using `.\gradlew.bat assembleRelease bundleRelease`. The outputs are
`android/app/build/outputs/apk/release/app-release.apk` and
`android/app/build/outputs/bundle/release/app-release.aab`.
