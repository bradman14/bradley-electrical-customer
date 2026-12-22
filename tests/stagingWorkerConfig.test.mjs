import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { validateStagingEnv } from '../scripts/validate-staging-env.mjs'

const workerConfig = await readFile(new URL('../wrangler.staging.jsonc', import.meta.url), 'utf8')
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const envExample = await readFile(new URL('../deploy/staging.env.example', import.meta.url), 'utf8')

test('staging Worker config isolates the staging Supabase project and workers.dev origin', () => {
  assert.match(workerConfig, /"name":\s*"bo-electrical-customer-staging"/)
  assert.match(workerConfig, /"SUPABASE_URL":\s*"https:\/\/lmvxwdienyzdkrghoumd\.supabase\.co"/)
  assert.match(workerConfig, /"workers_dev":\s*true/)
  assert.match(workerConfig, /bo-electrical-customer-staging\.bradleyodindo\.workers\.dev/)
  assert.doesNotMatch(workerConfig, /spnhijwecvqpjaobnsrg/)
  assert.doesNotMatch(workerConfig, /SUPABASE_ANON_KEY|EDGE_PROXY_SIGNING_SECRET/)
})

test('staging build and deploy commands name the staging Wrangler config explicitly', () => {
  assert.equal(packageJson.scripts['build:staging'], 'tsc -b && vite build --mode staging')
  assert.match(packageJson.scripts['deploy:staging'], /validate-staging-env\.mjs.*wrangler deploy --config wrangler\.staging\.jsonc/)
  assert.match(envExample, /lmvxwdienyzdkrghoumd\.supabase\.co/)
  assert.match(envExample, /replace-with-staging-publishable-key/)
  assert.match(envExample, /replace-with-staging-site-key/)
})

test('staging build preflight rejects production endpoints and placeholder keys', () => {
  assert.deepEqual(validateStagingEnv({
    VITE_SUPABASE_URL: 'https://lmvxwdienyzdkrghoumd.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'staging-public-key',
    VITE_TURNSTILE_SITEKEY: 'staging-site-key',
    VITE_BO_API_URL: 'https://bo-electrical-customer-staging.bradleyodindo.workers.dev/api',
  }), [])
  const errors = validateStagingEnv({
    VITE_SUPABASE_URL: 'https://spnhijwecvqpjaobnsrg.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'replace-with-staging-publishable-key',
    VITE_TURNSTILE_SITEKEY: '',
    VITE_BO_API_URL: 'https://production.example/api',
  })
  assert.ok(errors.some((error) => error.includes('VITE_SUPABASE_URL')))
  assert.ok(errors.includes('VITE_SUPABASE_ANON_KEY'))
  assert.ok(errors.includes('VITE_TURNSTILE_SITEKEY'))
  assert.ok(errors.some((error) => error.includes('VITE_BO_API_URL')))
})
