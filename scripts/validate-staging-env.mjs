import { loadEnv } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function validateStagingEnv(env) {
  const errors = []
  const required = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_TURNSTILE_SITEKEY', 'VITE_BO_API_URL']
  for (const key of required) {
    if (!env[key]?.trim() || /^(replace-with|your-)/i.test(env[key].trim())) errors.push(key)
  }
  if (env.VITE_SUPABASE_URL !== 'https://lmvxwdienyzdkrghoumd.supabase.co') errors.push('VITE_SUPABASE_URL must be the verified staging URL')
  if (env.VITE_BO_API_URL !== 'https://bo-electrical-customer-staging.bradleyodindo.workers.dev/api') errors.push('VITE_BO_API_URL must use the staging Worker')
  if (/spnhijwecvqpjaobnsrg/i.test(`${env.VITE_SUPABASE_URL} ${env.VITE_BO_API_URL}`)) errors.push('production endpoint detected')
  return errors
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = loadEnv('staging', process.cwd(), 'VITE_')
  const errors = validateStagingEnv(env)
  if (errors.length) {
    console.error(`Staging build blocked; configure these keys without printing their values: ${errors.join(', ')}`)
    process.exitCode = 1
  } else {
    console.log('Staging public build configuration is present and targets the verified staging endpoints.')
  }
}
