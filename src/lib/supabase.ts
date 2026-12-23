import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Supabase configuration missing')
}

// Customer access is limited to the request whose secret token is stored on
// this device. The database validates this header with row-level security.
const tokenAwareFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('bo_access_token') : null
  if (token) headers.set('bo_access_token', token)
  return fetch(input, { ...init, headers })
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: tokenAwareFetch },
  realtime: { params: { eventsPerSecond: 5 } },
})

// Token-scoped customer operations must use the anon role even when the
// customer is signed in. The database RLS policies validate bo_access_token.
export const customerAccess = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: tokenAwareFetch },
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    // Keep this non-session client isolated from the signed-in client's GoTrue instance.
    storageKey: 'bo-customer-access-auth',
  },
})

export const SERVICE_PHOTOS_BUCKET = 'service-photos'
