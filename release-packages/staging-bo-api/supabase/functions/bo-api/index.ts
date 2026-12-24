import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { corsHeaders as sdkCorsHeaders } from 'npm:@supabase/supabase-js@2.119.0/cors'
import {
  inspectProxyHeaders,
  sanitizeLegacyRequest,
  verifyProxyRequest,
} from './_shared/edge-proxy-auth.ts'
import {
  ACTION_CONFIG,
  isCustomerAction,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_FILES,
  readLimitedBody,
  RequestBodyError,
  type CustomerAction,
} from './_shared/request-limits.ts'
import {
  CUSTOMER_ACCOUNT_REQUEST_SELECT,
  mapCustomerAccountRequest,
  parseBookingFields,
} from './_shared/schema-compat.ts'

const ALLOWED_ORIGINS = new Set([
  'https://bradley-electrical.bradleyodindo.workers.dev',
  'https://bradley-electrical-customer.bradleyodindo.workers.dev',
  'https://app.boelectrical',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'https://localhost',
  'capacitor://localhost',
])

const MAX_MESSAGE_LENGTH = 2000
const PHOTO_BUCKET = 'service-photos'
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,256}$/
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const LEGACY_SHARED_LIMIT_MULTIPLIER = 10
const RATE_LIMIT_ERROR_MESSAGES: Record<CustomerAction, string> = {
  'submit-service-request':
    'Too many service request submissions. Please try again later.',
  'customer-messages':
    'Too many message requests. Please try again later.',
  'upload-request-photo':
    'Too many photo uploads. Please try again later.',
  'issue-access-token':
    'Too many token requests. Please try again later.',
  'claim-customer-request':
    'Too many account claim requests. Please try again later.',
  'customer-account':
    'Too many account requests. Please try again later.',
}

type JsonObject = Record<string, unknown>

type PhotoFormat = {
  mime: string
  extension: string
  signature: (bytes: Uint8Array) => boolean
}

const PHOTO_FORMATS: PhotoFormat[] = [
  {
    mime: 'image/jpeg',
    extension: 'jpg',
    signature: (bytes) =>
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff,
  },
  {
    mime: 'image/png',
    extension: 'png',
    signature: (bytes) =>
      bytes.length >= 8 &&
      [137, 80, 78, 71, 13, 10, 26, 10].every(
        (value, i) => bytes[i] === value,
      ),
  },
  {
    mime: 'image/webp',
    extension: 'webp',
    signature: (bytes) =>
      bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP',
  },
]

function corsHeaders(req: Request): Headers {
  const headers = new Headers(sdkCorsHeaders)

  headers.delete('Access-Control-Allow-Origin')

  const origin = req.headers.get('Origin')

  if (!origin || ALLOWED_ORIGINS.has(origin)) {
    if (origin) {
      headers.set('Access-Control-Allow-Origin', origin)
    }
  }

  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  headers.set(
    'Access-Control-Allow-Headers',
    'authorization, x-client-info, apikey, content-type, bo_access_token',
  )
  headers.set('Vary', 'Origin')
  headers.set('Access-Control-Max-Age', '86400')
  headers.set('Cache-Control', 'no-store')

  return headers
}

function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.get('Origin')
  return origin === null || ALLOWED_ORIGINS.has(origin)
}

async function hmacRateLimitHash(secret: string, scope: string, subject: string): Promise<string> {
  if (secret.length < 32) throw new Error('Rate limiting is not configured')
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${scope}\0${subject}`),
  )
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function consumeRateLimit(
  action: CustomerAction,
  subject: string,
  limitOverride?: number,
): Promise<{ allowed: boolean; retryAfter: number; unavailable?: boolean }> {
  try {
    const secret = Deno.env.get('RATE_LIMIT_HMAC_SECRET')
    if (!secret || secret.length < 32) {
      throw new Error('Rate limiting is not configured')
    }
    const config = ACTION_CONFIG[action]
    const limit = limitOverride ?? config.limit
    const keyHash = await hmacRateLimitHash(secret, config.scope, subject)
    const { data, error } = await getAdminClient().rpc('bo_consume_edge_rate_limits', {
      p_checks: [{
        scope: config.scope,
        key_hash: keyHash,
        limit_count: limit,
        window_seconds: 600,
      }],
    })
    if (error || typeof data !== 'object' || data === null) throw new Error('Rate-limit RPC failed')
    const result = data as { allowed?: unknown; retry_after?: unknown }
    if (result.allowed === true) return { allowed: true, retryAfter: 600 }
    if (result.allowed === false && typeof result.retry_after === 'number' && Number.isFinite(result.retry_after)) {
      return { allowed: false, retryAfter: Math.max(1, Math.ceil(result.retry_after)) }
    }
    throw new Error('Rate-limit RPC response was invalid')
  } catch {
    console.error('bo-api rate-limit check is unavailable', { action })
    return { allowed: false, retryAfter: 60, unavailable: true }
  }
}

async function enforceRateLimit(
  req: Request,
  action: CustomerAction,
  subject: string,
  limitOverride?: number,
): Promise<Response | null> {
  const limit = await consumeRateLimit(action, subject, limitOverride)
  if (limit.unavailable) {
    return json(req, { error: 'This service is temporarily unavailable. Please try again.' }, 503)
  }
  if (!limit.allowed) {
    const response = json(
      req,
      { error: RATE_LIMIT_ERROR_MESSAGES[action] },
      429,
    )
    response.headers.set('Retry-After', String(limit.retryAfter))
    return response
  }
  return null
}

type RequestContext = {
  proxyVerified: boolean
}

function json(
  req: Request,
  body: JsonObject,
  status = 200,
): Response {
  const headers = corsHeaders(req)

  headers.set(
    'Content-Type',
    'application/json; charset=utf-8',
  )

  return new Response(JSON.stringify(body), {
    status,
    headers,
  })
}

function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL')

  let secretKey =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
    Deno.env.get('SUPABASE_SECRET_KEY')

  const secretBundle = Deno.env.get('SUPABASE_SECRET_KEYS')

  if (!secretKey && secretBundle) {
    try {
      const parsed = JSON.parse(secretBundle) as Record<
        string,
        unknown
      >

      const candidate = parsed.default

      if (typeof candidate === 'string') {
        secretKey = candidate
      }
    } catch {
      throw new Error(
        'The configured Supabase secret bundle is invalid',
      )
    }
  }

  if (!url || !secretKey) {
    throw new Error(
      'Required server configuration is unavailable',
    )
  }

  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}

function parseRequestCredentials(
  requestId: unknown,
  token: unknown,
): { requestId: string; token: string } | null {
  if (
    typeof requestId !== 'string' ||
    !REQUEST_ID_PATTERN.test(requestId)
  ) {
    return null
  }

  if (
    typeof token !== 'string' ||
    !TOKEN_PATTERN.test(token)
  ) {
    return null
  }

  return {
    requestId,
    token,
  }
}

async function verifyCustomerRequest(
  requestId: string,
  token: string,
) {
  const supabase = getAdminClient()

  const { data, error } = await supabase
    .from('service_requests')
    .select('id, access_token, photo_paths')
    .eq('id', requestId)
    .eq('access_token', token)
    .maybeSingle()

  if (error) {
    console.error(
      'bo-api request ownership lookup failed',
    )

    throw new Response(
      'Request could not be verified.',
      { status: 503 },
    )
  }

  if (!data) {
    throw new Response(
      'Request not found or access denied.',
      { status: 404 },
    )
  }

  return {
    supabase,
    request: data as {
      id: string
      access_token: string
      photo_paths: string[] | null
    },
  }
}

type TurnstileVerification =
  | 'valid'
  | 'invalid'
  | 'unavailable'

async function verifyTurnstile(
  req: Request,
  token: unknown,
  action: 'booking' | 'photo_upload',
): Promise<TurnstileVerification> {
  if (
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > 2048
  ) {
    return 'invalid'
  }

  const secret = Deno.env.get('TURNSTILE_SECRET')

  if (!secret) {
    console.error(
      'bo-api Turnstile secret is not configured',
    )

    return 'unavailable'
  }

  const expectedHostnames = new Set(
    (
      Deno.env.get('TURNSTILE_HOSTNAMES') ??
      'bradley-electrical.bradleyodindo.workers.dev,app.boelectrical,bradley-electrical-customer.bradleyodindo.workers.dev'
    )
      .split(',')
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean),
  )

  if (!expectedHostnames.size) {
    console.error(
      'bo-api Turnstile hostname allowlist is not configured',
    )

    return 'unavailable'
  }

  const payload = new URLSearchParams({
    secret,
    response: token,
  })

  const remoteIp = req.headers.get('X-BO-Verified-Client-IP')?.trim()

  if (remoteIp && remoteIp.length <= 64 && !remoteIp.includes(',')) {
    payload.set('remoteip', remoteIp)
  }

  try {
    const response = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: {
          'Content-Type':
            'application/x-www-form-urlencoded',
        },
        body: payload,
        signal: AbortSignal.timeout(10_000),
      },
    )

    if (!response.ok) {
      console.error(
        'bo-api Turnstile Siteverify returned a non-success response',
      )

      return 'unavailable'
    }

    const result = await response.json() as {
      success?: boolean
      action?: string
      hostname?: string
    }

    const hostname =
      typeof result.hostname === 'string'
        ? result.hostname.toLowerCase()
        : ''

    return (
      result.success === true &&
      result.action === action &&
      expectedHostnames.has(hostname)
    )
      ? 'valid'
      : 'invalid'
  } catch {
    console.error(
      'bo-api Turnstile Siteverify could not be reached',
    )

    return 'unavailable'
  }
}

/* =========================================
   CUSTOMER SERVICE REQUEST SUBMISSION
========================================= */

async function handleServiceRequestSubmit(
  req: Request,
  context: RequestContext,
): Promise<Response> {
  if (req.method !== 'POST') {
    return json(
      req,
      { error: 'Method not allowed' },
      405,
    )
  }

  const body = await req.json().catch(() => null) as
    | JsonObject
    | null

  if (
    !body ||
    typeof body.fields !== 'object' ||
    body.fields === null ||
    Array.isArray(body.fields)
  ) {
    return json(
      req,
      {
        error:
          'The service request details are invalid.',
      },
      400,
    )
  }

  const fields = body.fields as JsonObject

  const customerName =
    typeof fields.customer_name === 'string'
      ? fields.customer_name.trim()
      : ''

  const {
    phone,
    problem,
    latitude,
    longitude,
  } = parseBookingFields(fields)

  const service =
    typeof fields.service === 'string'
      ? fields.service
      : ''

  const propertyType =
    typeof fields.property_type === 'string'
      ? fields.property_type
      : ''

  const location =
    typeof fields.location === 'string'
      ? fields.location.trim()
      : ''

  const allowedServices = new Set([
    'Electrical Installation',
    'Electrical Maintenance',
    'Electrical Fault Diagnosis',
    'Electrical Repairs',
    'Equipment Repair & Refurbishment',
    'Solar Power Solutions',
    'CCTV Installation',
    'Electric Fence Systems',
    'Fire Alarm Systems',
    'Access Control Systems',
  ])

  const allowedPropertyTypes = new Set([
    'House',
    'Apartment / Complex',
    'Business / Office',
    'Industrial / Warehouse',
    'Other',
  ])

  if (
    customerName.length < 2 ||
    customerName.length > 100
  ) {
    return json(
      req,
      {
        error:
          'Your name must contain 2 to 100 characters.',
      },
      400,
    )
  }

  if (!/^254(?:7|1)\d{8}$/.test(phone)) {
    return json(
      req,
      {
        error:
          'Enter a valid Kenyan mobile number.',
      },
      400,
    )
  }

  if (
    !allowedServices.has(service) ||
    !allowedPropertyTypes.has(propertyType)
  ) {
    return json(
      req,
      {
        error:
          'Choose a valid service and property type.',
      },
      400,
    )
  }

  if (
    location.length < 2 ||
    location.length > 200
  ) {
    return json(
      req,
      {
        error:
          'Your location must contain 2 to 200 characters.',
      },
      400,
    )
  }

  if (
    problem !== null &&
    problem.length > 2000
  ) {
    return json(
      req,
      {
        error:
          'The problem description must be 2,000 characters or fewer.',
      },
      400,
    )
  }

  const hasCoordinates =
    latitude !== null ||
    longitude !== null

  if (
    hasCoordinates &&
    (
      typeof latitude !== 'number' ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      typeof longitude !== 'number' ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    )
  ) {
    return json(
      req,
      {
        error:
          'The GPS location is invalid. Please remove it and try again.',
      },
      400,
    )
  }

  const verification = await verifyTurnstile(
    req,
    body.turnstile_token,
    'booking',
  )

  if (verification === 'unavailable') {
    return json(
      req,
      {
        error:
          'Security verification is temporarily unavailable. Please try again.',
      },
      503,
    )
  }

  if (verification !== 'valid') {
    return json(
      req,
      {
        error:
          'Security check failed. Please complete it again.',
      },
      403,
    )
  }

  const supabase = getAdminClient()

  let customerUser: {
    id: string
    email?: string
  } | null = null

  // The app sends its active Supabase session as a Bearer token.
  // Keep the optional body field for older clients, but prefer the header.
  const customerJwt = bearerToken(req) ?? body.customer_jwt
  if (customerJwt !== undefined && customerJwt !== null && customerJwt !== '') {
    if (typeof customerJwt !== 'string' || customerJwt.length > 4096) {
      return json(
        req,
        { error: 'Your customer session could not be verified.' },
        401,
      )
    }

    const { data, error } = await supabase.auth.getUser(customerJwt)
    if (error || !data.user) {
      return json(
        req,
        { error: 'Your customer session expired. Please sign in again.' },
        401,
      )
    }

    customerUser = {
      id: data.user.id,
      email: data.user.email ?? undefined,
    }
  }

  if (!context.proxyVerified && customerUser) {
    const limited = await enforceRateLimit(
      req,
      'submit-service-request',
      `user:${customerUser.id}`,
    )
    if (limited) return limited
  }

  const accessToken = randomToken(48)
  const reference = `BO-${randomToken(8)}`

  const { data, error } = await supabase
    .from('service_requests')
    .insert({
      access_token: accessToken,
      reference,
      customer_user_id:
        customerUser?.id ?? null,
      customer_email:
        customerUser?.email ?? null,
      customer_name: customerName,
      phone,
      service,
      property_type: propertyType,
      location,
      problem,
      latitude:
        hasCoordinates ? latitude : null,
      longitude:
        hasCoordinates ? longitude : null,
    })
    .select('id, reference')
    .single()

  if (error || !data) {
    console.error(
      'bo-api customer request insert failed',
    )

    return json(
      req,
      {
        error:
          'Your request could not be saved. Please try again.',
      },
      503,
    )
  }

  return json(
    req,
    {
      id: data.id,
      reference: data.reference,
      access_token: accessToken,
    },
    201,
  )
}

/* =========================================
   CUSTOMER MESSAGES
========================================= */

async function handleCustomerMessages(
  req: Request,
  context: RequestContext,
): Promise<Response> {
  if (req.method !== 'POST') {
    return json(
      req,
      { error: 'Method not allowed' },
      405,
    )
  }

  const body = await req.json().catch(() => null) as
    | JsonObject
    | null

  if (!body) {
    return json(
      req,
      {
        error:
          'A valid request ID and access token are required.',
      },
      400,
    )
  }

  const credentials = parseRequestCredentials(
    body.request_id,
    body.access_token,
  )

  if (!credentials) {
    return json(
      req,
      {
        error:
          'A valid request ID and access token are required.',
      },
      400,
    )
  }

  const { supabase } = await verifyCustomerRequest(
    credentials.requestId,
    credentials.token,
  )

  if (!context.proxyVerified) {
    const limited = await enforceRateLimit(
      req,
      'customer-messages',
      `request:${credentials.requestId}:${credentials.token}`,
    )
    if (limited) return limited
  }

  if (body.action === 'list') {
    const { data, error } = await supabase
      .from('request_messages')
      .select('id, sender, body, created_at')
      .eq('request_id', credentials.requestId)
      .order('created_at', { ascending: true })

    if (error) {
      console.error(
        'bo-api customer message retrieval failed',
      )

      return json(
        req,
        {
          error:
            'Messages could not be loaded. Please try again.',
        },
        503,
      )
    }

    return json(req, {
      messages: data ?? [],
    })
  }

  const message =
    typeof body.body === 'string'
      ? body.body.trim()
      : ''

  if (
    !message ||
    message.length > MAX_MESSAGE_LENGTH
  ) {
    return json(
      req,
      {
        error:
          `Message must contain 1 to ${MAX_MESSAGE_LENGTH} characters.`,
      },
      400,
    )
  }

  const { data, error } = await supabase
    .from('request_messages')
    .insert({
      request_id: credentials.requestId,
      sender: 'customer',
      body: message,
    })
    .select('id, sender, body, created_at')
    .single()

  if (error || !data) {
    console.error(
      'bo-api customer message insert failed',
    )

    return json(
      req,
      {
        error:
          'Your message could not be sent. Please try again.',
      },
      503,
    )
  }

  return json(
    req,
    { message: data },
    201,
  )
}

/* =========================================
   PHOTO UPLOAD
========================================= */

async function handlePhotoUpload(
  req: Request,
  context: RequestContext,
): Promise<Response> {
  if (req.method !== 'POST') {
    return json(
      req,
      { error: 'Method not allowed' },
      405,
    )
  }

  let form: FormData

  try {
    form = await req.formData()
  } catch {
    return json(
      req,
      {
        error:
          'The photo upload was not valid multipart form data.',
      },
      400,
    )
  }

  const credentials = parseRequestCredentials(
    form.get('request_id'),
    form.get('access_token'),
  )

  const turnstileToken =
    form.get('turnstile_token')

  const photos = form.getAll('photo')

  if (
    !credentials ||
    photos.length < 1 ||
    photos.length > MAX_PHOTO_FILES ||
    photos.some(
      (photo) => !(photo instanceof File),
    )
  ) {
    return json(
      req,
      {
        error:
          'A valid request, security check and 1 to 5 photos are required.',
      },
      400,
    )
  }

  const { requestId, token } = credentials
  const photoFiles = photos as File[]

  if (
    photoFiles.some(
      (photo) =>
        !photo.size ||
        photo.size > MAX_PHOTO_BYTES,
    )
  ) {
    return json(
      req,
      {
        error:
          'Each image must be greater than 0 bytes and no larger than 5 MB.',
      },
      413,
    )
  }

  const { supabase, request } =
    await verifyCustomerRequest(
      requestId,
      token,
    )

  if (!context.proxyVerified) {
    const limited = await enforceRateLimit(
      req,
      'upload-request-photo',
      `request:${requestId}:${token}`,
    )
    if (limited) return limited
  }

  const existingPaths = Array.isArray(
    request.photo_paths,
  )
    ? request.photo_paths
    : []

  if (
    existingPaths.length + photoFiles.length > MAX_PHOTO_FILES
  ) {
    return json(
      req,
      {
        error:
          'This request can have no more than 5 photos.',
      },
      409,
    )
  }

  const verification = await verifyTurnstile(
    req,
    turnstileToken,
    'photo_upload',
  )

  if (verification === 'unavailable') {
    return json(
      req,
      {
        error:
          'Security verification is temporarily unavailable. Please try again.',
      },
      503,
    )
  }

  if (verification !== 'valid') {
    return json(
      req,
      {
        error:
          'Security check failed. Please complete it again.',
      },
      403,
    )
  }

  const uploadedPaths: string[] = []

  for (const photo of photoFiles) {
    const format = PHOTO_FORMATS.find(
      (candidate) =>
        candidate.mime === photo.type.toLowerCase(),
    )

    if (!format) {
      await cleanupUploadedPhotos(
        supabase,
        uploadedPaths,
      )

      return json(
        req,
        {
          error:
            'Supported photo formats are JPEG, PNG and WebP.',
        },
        415,
      )
    }

    const bytes = new Uint8Array(
      await photo.arrayBuffer(),
    )

    if (!format.signature(bytes)) {
      await cleanupUploadedPhotos(
        supabase,
        uploadedPaths,
      )

      return json(
        req,
        {
          error:
            'A selected file does not appear to be a valid JPEG, PNG or WebP image.',
        },
        415,
      )
    }

    const path =
      `${requestId}/${crypto.randomUUID()}.${format.extension}`

    const { error: uploadError } = await supabase
      .storage
      .from(PHOTO_BUCKET)
      .upload(path, bytes, {
        contentType: format.mime,
        cacheControl: '3600',
        upsert: false,
      })

    if (uploadError) {
      await cleanupUploadedPhotos(
        supabase,
        uploadedPaths,
      )

      console.error(
        'bo-api private photo storage upload failed',
      )

      return json(
        req,
        {
          error:
            'The photos could not be stored securely. Please try again.',
        },
        503,
      )
    }

    uploadedPaths.push(path)
  }

  const { data: attached, error: updateError } =
    await supabase.rpc(
      'bo_append_customer_photos',
      {
        p_request_id: requestId,
        p_access_token: token,
        p_photo_paths: uploadedPaths,
      },
    )

  if (updateError || attached !== true) {
    await cleanupUploadedPhotos(
      supabase,
      uploadedPaths,
    )

    if (updateError) {
      console.error(
        'bo-api photo path persistence failed',
      )

      return json(
        req,
        {
          error:
            'The photos could not be attached securely. Please try again.',
        },
        503,
      )
    }

    return json(
      req,
      {
        error:
          'This request can have no more than 5 photos.',
      },
      409,
    )
  }

  return json(
    req,
    { paths: uploadedPaths },
    201,
  )
}

async function cleanupUploadedPhotos(
  supabase: ReturnType<typeof getAdminClient>,
  paths: string[],
) {
  if (!paths.length) return

  const { error } = await supabase
    .storage
    .from(PHOTO_BUCKET)
    .remove(paths)

  if (error) {
    console.error(
      'bo-api unattached photo cleanup failed',
    )
  }
}

/* =========================================
   CUSTOMER AUTHENTICATION
========================================= */

function bearerToken(req: Request): string | null {
  const authorization =
    req.headers.get('Authorization')

  if (
    !authorization
      ?.toLowerCase()
      .startsWith('bearer ')
  ) {
    return null
  }

  const token = authorization.slice(7).trim()

  return token || null
}

async function authenticatedUser(req: Request) {
  const token = bearerToken(req)

  if (!token) return null

  try {
    const supabase = getAdminClient()

    const { data, error } =
      await supabase.auth.getUser(token)

    if (error || !data.user) {
      return null
    }

    return data.user
  } catch {
    return null
  }
}


/* =========================================
   CLAIM CUSTOMER REQUEST
========================================= */

async function handleClaimCustomerRequest(
  req: Request,
  context: RequestContext,
): Promise<Response> {
  if (req.method !== 'POST') {
    return json(
      req,
      { error: 'Method not allowed' },
      405,
    )
  }

  const user = await authenticatedUser(req)

  if (!user) {
    return json(
      req,
      {
        error:
          'A valid customer sign-in is required.',
      },
      401,
    )
  }

  if (!context.proxyVerified) {
    const limited = await enforceRateLimit(
      req,
      'claim-customer-request',
      `user:${user.id}`,
    )
    if (limited) return limited
  }

  if (!user.email_confirmed_at) {
    return json(
      req,
      {
        error:
          'A verified email address is required to claim this request.',
      },
      403,
    )
  }

  const body = await req.json().catch(() => null) as
    | JsonObject
    | null

  // FIX: Use the existing credentials parser.
  const credentials = body
    ? parseRequestCredentials(
        body.request_id,
        body.access_token,
      )
    : null

  if (!credentials) {
    return json(
      req,
      {
        error:
          'A valid request ID and access token are required.',
      },
      400,
    )
  }

  const supabase = getAdminClient()

  // The database RPC owns the atomic ownership decision. The Edge Function
  // supplies only the verified auth user ID and the validated request
  // credentials; it never trusts customer IDs or email addresses from the
  // request body.
  const { data, error } = await supabase.rpc(
    'bo_edge_claim_customer_request',
    {
      p_request_id: credentials.requestId,
      p_access_token: credentials.token,
      p_user_id: user.id,
    },
  )

  if (error) {
    const code = (error as { code?: string }).code

    if (code === 'PT409') {
      return json(
        req,
        {
          error:
            'This request is already linked to another account.',
        },
        409,
      )
    }

    if (code === 'PT401') {
      return json(
        req,
        {
          error:
            'A valid customer sign-in is required.',
        },
        401,
      )
    }

    if (code === 'PT403') {
      return json(
        req,
        {
          error:
            'A verified email address is required to claim this request.',
        },
        403,
      )
    }

    if (code === 'PT404') {
      return json(
        req,
        {
          error:
            'Request not found or access denied.',
        },
        404,
      )
    }

    if (code === 'PT400') {
      return json(
        req,
        {
          error:
            'A valid request ID and access token are required.',
        },
        400,
      )
    }

    console.error(
      'bo-api customer request claim RPC failed',
      { code },
    )

    return json(
      req,
      {
        error:
          'The request could not be claimed. Please try again.',
      },
      503,
    )
  }

  if (data !== true) {
    console.error(
      'bo-api customer request claim RPC returned an unexpected result',
    )

    return json(
      req,
      {
        error:
          'The request could not be claimed. Please try again.',
      },
      503,
    )
  }

  return json(
    req,
    {
      id: credentials.requestId,
      claimed: true,
    },
  )
}

/* =========================================
   CUSTOMER ACCOUNT
========================================= */

async function handleCustomerAccount(
  req: Request,
  context: RequestContext,
): Promise<Response> {
  if (req.method !== 'POST') {
    return json(
      req,
      { error: 'Method not allowed' },
      405,
    )
  }

  const user = await authenticatedUser(req)

  if (!user) {
    return json(
      req,
      {
        error:
          'A valid customer sign-in is required.',
      },
      401,
    )
  }

  if (!context.proxyVerified) {
    const limited = await enforceRateLimit(
      req,
      'customer-account',
      `user:${user.id}`,
    )
    if (limited) return limited
  }

  const supabase = getAdminClient()

  const email =
    user.email_confirmed_at
      ? user.email?.trim().toLowerCase() ?? null
      : null

  const customerRows: JsonObject[] = []
  const ownedCustomerIds: string[] = []
  const seenCustomerIds = new Set<string>()

  const addCustomers = (rows: JsonObject[] | null, owned: boolean) => {
    for (const row of rows ?? []) {
      const id = typeof row.id === 'string' ? row.id : null
      if (!id || seenCustomerIds.has(id)) continue
      seenCustomerIds.add(id)
      if (owned) ownedCustomerIds.push(id)
      customerRows.push(row)
    }
  }

  const { data: ownedCustomers, error: ownedCustomerError } =
    await supabase
      .from('customers')
      .select('id, full_name, phone, email, location')
      .eq('auth_user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(20)

  if (ownedCustomerError) {
    console.error(
      'bo-api customer profile lookup failed',
    )

    return json(
      req,
      {
        error:
          'Customer profile could not be loaded.',
      },
      503,
    )
  }

  addCustomers(ownedCustomers, true)

  if (email) {
    const { data: unownedEmailCustomers, error: emailCustomerError } =
      await supabase
        .from('customers')
        .select('id, full_name, phone, email, location')
        .is('auth_user_id', null)
        .eq('email', email)
        .order('created_at', { ascending: true })
        .limit(20)

    if (emailCustomerError) {
      console.error(
        'bo-api customer email profile lookup failed',
      )

      return json(
        req,
        {
          error:
            'Customer profile could not be loaded.',
        },
        503,
      )
    }

    addCustomers(unownedEmailCustomers, false)
  }

  const requestRows: JsonObject[] = []
  const seenRequestIds = new Set<string>()

  const addRequests = (rows: JsonObject[] | null) => {
    for (const row of rows ?? []) {
      const id = typeof row.id === 'string' ? row.id : null
      if (!id || seenRequestIds.has(id)) continue
      seenRequestIds.add(id)
      requestRows.push(row)
    }
  }

  const { data: ownedRequests, error: ownedError } =
    await supabase
      .from('service_requests')
      .select(
        CUSTOMER_ACCOUNT_REQUEST_SELECT,
      )
      .eq('customer_user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(30)

  if (ownedError) {
    console.error(
      'bo-api customer account request lookup failed',
    )

    return json(
      req,
      {
        error:
          'Customer requests could not be loaded.',
      },
      503,
    )
  }

  addRequests(ownedRequests)

  if (email) {
    // customer_email is stored as lower(trim(email)) by the ownership trigger
    // and claim RPC. Use exact equality so LIKE metacharacters such as `_` and
    // `%` in an address can never match another customer's email. Only unowned
    // legacy requests are matched by email; an owned request must match its
    // owner ID so a stale email can never expose another account's request.
    const { data: emailRequests, error: emailError } =
      await supabase
        .from('service_requests')
        .select(
          CUSTOMER_ACCOUNT_REQUEST_SELECT,
        )
        .is('customer_user_id', null)
        .eq('customer_email', email)
        .order('created_at', { ascending: false })
        .limit(30)

    if (emailError) {
      console.error(
        'bo-api customer account email lookup failed',
      )

      return json(
        req,
        {
          error:
            'Customer requests could not be loaded.',
        },
        503,
      )
    }

    addRequests(emailRequests)
  }

  if (email && ownedCustomerIds.length > 0) {
    // Only owned customer directory records (auth_user_id = user.id) may link
    // legacy anonymous requests that have neither an owner nor a different email.
    // Owned requests are already fetched above; matching-email requests too.
    const { data: customerRequests, error: customerRequestError } =
      await supabase
        .from('service_requests')
        .select(
          CUSTOMER_ACCOUNT_REQUEST_SELECT,
        )
        .in('customer_id', ownedCustomerIds)
        .is('customer_user_id', null)
        .is('customer_email', null)
        .order('created_at', { ascending: false })
        .limit(30)

    if (customerRequestError) {
      console.error(
        'bo-api customer account linked request lookup failed',
      )

      return json(
        req,
        {
          error:
            'Customer requests could not be loaded.',
        },
        503,
      )
    }

    addRequests(customerRequests)
  }

  requestRows.sort((left, right) =>
    String(right.created_at ?? '').localeCompare(
      String(left.created_at ?? ''),
    ),
  )

  const customers = customerRows.map((row) => ({
    full_name: row.full_name,
    phone: row.phone,
    email: row.email ?? null,
    location: row.location ?? '',
  }))

  return json(req, {
    requests: requestRows
      .slice(0, 30)
      .map(mapCustomerAccountRequest),
    customers,
  })
}

/* =========================================
   TOKEN GENERATION
========================================= */

function randomToken(length: number): string {
  const alphabet =
    'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

  const bytes = crypto.getRandomValues(
    new Uint8Array(length),
  )

  let out = ''

  for (let i = 0; i < length; i++) {
    out += alphabet[
      bytes[i] % alphabet.length
    ]
  }

  return out
}

async function sha256Hex(
  input: string,
): Promise<string> {
  const data = new TextEncoder().encode(input)

  const digest = await crypto.subtle.digest(
    'SHA-256',
    data,
  )

  return Array.from(
    new Uint8Array(digest),
  )
    .map((byte) =>
      byte.toString(16).padStart(2, '0')
    )
    .join('')
}

/* =========================================
   MAIN API ROUTER
========================================= */

Deno.serve(async (incomingReq: Request) => {
  let req = incomingReq;
  if (!isAllowedOrigin(req)) {
    return json(
      req,
      { error: 'Origin is not allowed.' },
      403,
    )
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(req),
    })
  }

  const action = new URL(req.url)
    .pathname
    .split('/')
    .filter(Boolean)
    .pop()

  try {
    if (
      req.method === 'GET' &&
      ['', 'bo-api', 'health', 'api'].includes(
        action ?? '',
      )
    ) {
      return json(req, {
        status: 'OK',
        service: 'B.O Electrical Solutions Backend',
      })
    }

    const actionName = action ?? ''
    const resolvedAction: CustomerAction | null =
      isCustomerAction(actionName) ? actionName : null
    if (!resolvedAction) {
      return json(req, { error: 'Not found' }, 404)
    }

    const proxySecret = Deno.env.get('EDGE_PROXY_SIGNING_SECRET')
    if (!proxySecret || proxySecret.length < 32) {
      console.error('bo-api proxy signing secret is not configured')
      return json(req, { error: 'The customer API is temporarily unavailable.' }, 503)
    }
    const requireSignedProxy = Deno.env.get('REQUIRE_SIGNED_PROXY') !== 'false'
    const proxyInspection = inspectProxyHeaders(
      req,
      Math.floor(Date.now() / 1000),
    )

    if (proxyInspection.kind === 'invalid') {
      return json(req, { error: 'Request could not be verified.' }, 401)
    }

    if (proxyInspection.kind === 'none' && requireSignedProxy) {
      return json(req, { error: 'Request could not be verified.' }, 401)
    }

    if (proxyInspection.kind === 'none') {
      // Temporary bridge for already-installed app versions during release.
      // Never trust client-supplied IP headers on this direct path. Apply a
      // bounded shared bucket before reading the body, then apply verified
      // subject buckets where available in the handlers.
      const config = ACTION_CONFIG[resolvedAction]
      const limited = await enforceRateLimit(
        req,
        resolvedAction,
        `legacy-fallback:${resolvedAction}`,
        config.limit * LEGACY_SHARED_LIMIT_MULTIPLIER,
      )
      if (limited) return limited
      console.log('bo-api legacy direct request', {
        action: resolvedAction,
      })
    }

    let bodyBytes: ArrayBuffer
    try {
      bodyBytes = await readLimitedBody(
        req,
        ACTION_CONFIG[resolvedAction].maxBodyBytes,
      )
    } catch (error) {
      if (error instanceof RequestBodyError && error.code === 'too_large') {
        return json(
          req,
          {
            error: resolvedAction === 'upload-request-photo'
              ? 'Photo uploads are too large. Each image must be 5 MB or less.'
              : 'The request body is too large.',
          },
          413,
        )
      }
      return json(req, { error: 'The request body could not be read.' }, 400)
    }

    const requestHeaders = new Headers(req.headers)
    requestHeaders.delete('Content-Length')
    requestHeaders.delete('Transfer-Encoding')
    const methodAllowsBody = req.method !== 'GET' && req.method !== 'HEAD'
    req = new Request(req.url, {
      method: req.method,
      headers: requestHeaders,
      ...(methodAllowsBody ? { body: bodyBytes } : {}),
    })

    let context: RequestContext = { proxyVerified: false }
    if (proxyInspection.kind === 'valid') {
      const verified = await verifyProxyRequest(
        req,
        actionName,
        proxySecret,
        async (nonceHash) => {
          const { data, error } = await getAdminClient().rpc(
            'bo_consume_edge_proxy_nonce',
            { p_nonce_hash: nonceHash },
          )
          return !error && data === true
        },
        Math.floor(Date.now() / 1000),
        bodyBytes,
      )
      if (!verified) return json(req, { error: 'Request could not be verified.' }, 401)
      req = verified.request
      context = { proxyVerified: true }
      const limited = await enforceRateLimit(
        req,
        resolvedAction,
        `ip:${verified.clientIp}`,
      )
      if (limited) return limited
    } else {
      // Temporary bridge for already-installed app versions during release.
      // Disable this compatibility path after the Worker-backed app is live.
      req = sanitizeLegacyRequest(req)
    }

    if (action === 'issue-access-token') {
      if (req.method !== 'POST') {
        return json(
          req,
          { error: 'Method not allowed' },
          405,
        )
      }

      const token = randomToken(48)
      const tokenHash = await sha256Hex(token)

      return json(req, {
        token,
        tokenHash,
      })
    }

    if (action === 'customer-messages') {
      return await handleCustomerMessages(req, context)
    }

    if (action === 'upload-request-photo') {
      return await handlePhotoUpload(req, context)
    }

    if (action === 'submit-service-request') {
      return await handleServiceRequestSubmit(req, context)
    }

    if (action === 'claim-customer-request') {
      return await handleClaimCustomerRequest(req, context)
    }

    if (action === 'customer-account') {
      return await handleCustomerAccount(req, context)
    }

    return json(
      req,
      { error: 'Not found' },
      404,
    )
  } catch (error) {
    if (error instanceof Response) {
      return json(
        req,
        { error: await error.text() },
        error.status,
      )
    }

    console.error(
      'bo-api request failed unexpectedly',
    )

    return json(
      req,
      {
        error:
          'Something went wrong. Please try again.',
      },
      500,
    )
  }
})
