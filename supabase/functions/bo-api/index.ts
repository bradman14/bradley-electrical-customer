import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders as sdkCorsHeaders } from 'npm:@supabase/supabase-js@2/cors'

const ALLOWED_ORIGINS = new Set([
  'https://bradley-electrical.bradleyodindo.workers.dev',
  'https://bradley-electrical-customer.bradleyodindo.workers.dev',
  'http://localhost:5173',
])
const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const MAX_MESSAGE_LENGTH = 2000
const MAX_REQUEST_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024
const PHOTO_BUCKET = 'service-photos'
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,256}$/
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type JsonObject = Record<string, unknown>
type PhotoFormat = { mime: string; extension: string; signature: (bytes: Uint8Array) => boolean }

const PHOTO_FORMATS: PhotoFormat[] = [
  {
    mime: 'image/jpeg',
    extension: 'jpg',
    signature: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  {
    mime: 'image/png',
    extension: 'png',
    signature: (bytes) => bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value),
  },
  {
    mime: 'image/webp',
    extension: 'webp',
    signature: (bytes) => bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP',
  },
]

function corsHeaders(_req: Request): Headers {
  // This endpoint authenticates each customer with their per-request access token
  // and does not use browser cookies. The SDK's wildcard CORS headers support
  // installed PWAs and future hosting origins without breaking preflight checks.
  const headers = new Headers(sdkCorsHeaders)
  headers.set('Access-Control-Max-Age', '86400')
  headers.set('Cache-Control', 'no-store')
  return headers
}

function json(req: Request, body: JsonObject, status = 200): Response {
  const headers = corsHeaders(req)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers })
}

function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL')
  // Keep compatibility with the live project's configured secret bundle.
  // A standalone service-role key is also supported for other environments.
  let secretKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')
  const secretBundle = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (!secretKey && secretBundle) {
    try {
      const parsed = JSON.parse(secretBundle) as Record<string, unknown>
      const candidate = parsed.default
      if (typeof candidate === 'string') secretKey = candidate
    } catch {
      throw new Error('The configured Supabase secret bundle is invalid')
    }
  }
  if (!url || !secretKey) throw new Error('Required server configuration is unavailable')
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

function validRequestCredentials(requestId: unknown, token: unknown): requestId is string {
  return typeof requestId === 'string' && REQUEST_ID_PATTERN.test(requestId)
    && typeof token === 'string' && TOKEN_PATTERN.test(token)
}

async function verifyCustomerRequest(requestId: string, token: string) {
  const supabase = getAdminClient()
  const { data, error } = await supabase
    .from('service_requests')
    .select('id, access_token, photo_paths')
    .eq('id', requestId)
    .eq('access_token', token)
    .maybeSingle()

  if (error) {
    console.error('bo-api request ownership lookup failed')
    throw new Response('Request could not be verified.', { status: 503 })
  }
  if (!data) throw new Response('Request not found or access denied.', { status: 404 })
  return { supabase, request: data as { id: string; access_token: string; photo_paths: string[] | null } }
}

async function handleCustomerMessages(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  const body = await req.json().catch(() => null) as JsonObject | null
  if (!body || !validRequestCredentials(body.request_id, body.access_token)) {
    return json(req, { error: 'A valid request ID and access token are required.' }, 400)
  }

  const { supabase } = await verifyCustomerRequest(body.request_id, body.access_token)
  if (body.action === 'list') {
    const { data, error } = await supabase
      .from('request_messages')
      .select('id, sender, body, created_at')
      .eq('request_id', body.request_id)
      .order('created_at', { ascending: true })
    if (error) {
      console.error('bo-api customer message retrieval failed')
      return json(req, { error: 'Messages could not be loaded. Please try again.' }, 503)
    }
    return json(req, { messages: data ?? [] })
  }

  const message = typeof body.body === 'string' ? body.body.trim() : ''
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return json(req, { error: `Message must contain 1 to ${MAX_MESSAGE_LENGTH} characters.` }, 400)
  }
  const { data, error } = await supabase
    .from('request_messages')
    .insert({ request_id: body.request_id, sender: 'customer', body: message })
    .select('id, sender, body, created_at')
    .single()
  if (error || !data) {
    console.error('bo-api customer message insert failed')
    return json(req, { error: 'Your message could not be sent. Please try again.' }, 503)
  }
  return json(req, { message: data }, 201)
}

async function handlePhotoUpload(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  // Content-Length is optional for streamed/chunked requests. Validate it
  // when supplied, then always enforce the actual File size below.
  const contentLengthHeader = req.headers.get('Content-Length')
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader)
    if (!Number.isFinite(declaredLength) || declaredLength <= 0 || declaredLength > MAX_REQUEST_BODY_BYTES) {
      return json(req, { error: 'Photo upload is too large. Each image must be 5 MB or less.' }, 413)
    }
  }

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return json(req, { error: 'The photo upload was not valid multipart form data.' }, 400)
  }
  const requestId = form.get('request_id')
  const token = form.get('access_token')
  const photo = form.get('photo')
  if (!validRequestCredentials(requestId, token) || !(photo instanceof File)) {
    return json(req, { error: 'A valid request ID, access token and photo are required.' }, 400)
  }
  if (!photo.size || photo.size > MAX_PHOTO_BYTES) {
    return json(req, { error: 'Each image must be greater than 0 bytes and no larger than 5 MB.' }, 413)
  }
  const format = PHOTO_FORMATS.find((candidate) => candidate.mime === photo.type.toLowerCase())
  if (!format) return json(req, { error: 'Supported photo formats are JPEG, PNG and WebP.' }, 415)
  const bytes = new Uint8Array(await photo.arrayBuffer())
  if (!format.signature(bytes)) return json(req, { error: 'The selected file does not appear to be a valid JPEG, PNG or WebP image.' }, 415)

  const { supabase, request } = await verifyCustomerRequest(requestId, token)
  const existingPaths = Array.isArray(request.photo_paths) ? request.photo_paths : []
  if (existingPaths.length >= 5) return json(req, { error: 'This request already has the maximum of 5 photos.' }, 409)

  const path = `${requestId}/${crypto.randomUUID()}.${format.extension}`
  const { error: uploadError } = await supabase.storage.from(PHOTO_BUCKET).upload(path, bytes, {
    contentType: format.mime,
    cacheControl: '3600',
    upsert: false,
  })
  if (uploadError) {
    console.error('bo-api private photo storage upload failed')
    return json(req, { error: 'The photo could not be stored securely. Please try again.' }, 503)
  }

  const { error: updateError } = await supabase
    .from('service_requests')
    .update({ photo_paths: [...existingPaths, path] })
    .eq('id', requestId)
    .eq('access_token', token)
  if (updateError) {
    await supabase.storage.from(PHOTO_BUCKET).remove([path]).catch(() => ({ data: null, error: null }))
    console.error('bo-api photo path persistence failed')
    return json(req, { error: 'The photo uploaded but could not be attached to the request. Please try again.' }, 503)
  }
  return json(req, { path }, 201)
}

function randomToken(length: number): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let out = ''
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function handleLegacyUpload(req: Request): Promise<Response> {
  const form = await req.formData()
  const photo = form.get('photo')
  if (!(photo instanceof File)) return json(req, { error: 'No photo was uploaded.' }, 400)
  if (!photo.size || photo.size > MAX_PHOTO_BYTES) return json(req, { error: 'Photo must be between 1 byte and 5 MB.' }, 413)
  const format = PHOTO_FORMATS.find((candidate) => candidate.mime === photo.type.toLowerCase())
  if (!format) return json(req, { error: 'Only JPEG, PNG and WebP images are allowed.' }, 415)
  const bytes = new Uint8Array(await photo.arrayBuffer())
  if (!format.signature(bytes)) return json(req, { error: 'The selected file is not a valid supported image.' }, 415)
  const fileName = `${Date.now()}-${crypto.randomUUID()}.${format.extension}`
  const { error } = await getAdminClient().storage.from(PHOTO_BUCKET).upload(fileName, bytes, {
    contentType: format.mime,
    cacheControl: '3600',
    upsert: false,
  })
  if (error) return json(req, { error: 'Could not upload photo.' }, 503)
  return json(req, { message: 'Photo uploaded successfully!', fileName }, 201)
}

async function handleLegacyServiceRequest(req: Request): Promise<Response> {
  const body = await req.json().catch(() => null) as JsonObject | null
  if (!body) return json(req, { error: 'A valid JSON request is required.' }, 400)
  const { name, phone, service, property, location, problem, photo_url, latitude, longitude } = body
  if (!name || !phone || !service || !location) {
    return json(req, { error: 'Name, phone, service and location are required.' }, 400)
  }
  const { data, error } = await getAdminClient().from('service_requests').insert([{
    customer_name: name, phone, service, property_type: property, location, problem,
    photo_url, latitude: latitude ?? null, longitude: longitude ?? null,
  }]).select().single()
  if (error || !data) return json(req, { error: 'Could not save service request.' }, 503)
  return json(req, { message: 'Service request received successfully!', request: data }, 201)
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) })

  const action = new URL(req.url).pathname.split('/').filter(Boolean).pop()
  try {
    if (req.method === 'GET' && ['', 'bo-api', 'health', 'api'].includes(action ?? '')) {
      return json(req, { status: 'OK', service: 'B.O Electrical Solutions Backend' })
    }
    if (action === 'issue-access-token') {
      if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
      const token = randomToken(48)
      const tokenHash = await sha256Hex(token)
      return json(req, { token, tokenHash })
    }
    if (action === 'customer-messages') return await handleCustomerMessages(req)
    if (action === 'upload-request-photo') return await handlePhotoUpload(req)
    if (['upload-photo', 'api-upload-photo'].includes(action ?? '') && req.method === 'POST') {
      return await handleLegacyUpload(req)
    }
    if (['service-requests', 'api-service-requests'].includes(action ?? '') && req.method === 'POST') {
      return await handleLegacyServiceRequest(req)
    }
    return json(req, { error: 'Not found' }, 404)
  } catch (error) {
    if (error instanceof Response) return json(req, { error: await error.text() }, error.status)
    console.error('bo-api request failed unexpectedly')
    return json(req, { error: 'Something went wrong. Please try again.' }, 500)
  }
})
