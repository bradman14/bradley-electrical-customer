import assert from 'node:assert/strict'
import test from 'node:test'
import worker from '../src/worker.ts'
import { verifyProxyRequest } from '../supabase/functions/bo-api/_shared/edge-proxy-auth.ts'
import {
  composeBookingLocation,
  normalizeKenyanPhone,
  prepareBookingFields,
  submitBookingRequest,
  type BookingFormInput,
} from '../src/lib/booking.ts'

const baseInput: BookingFormInput = {
  name: '  Test Customer  ',
  phone: '0713 616 932',
  service: 'Electrical Repairs',
  propertyType: 'House',
  location: '  Kilimani, Nairobi  ',
  landmark: '  Yaya Centre  ',
  description: '  A socket is sparking.  ',
  appointmentDate: '2026-12-26',
  appointmentTime: 'Morning (8 AM–12 PM)',
  gps: { lat: -1.2921, lng: 36.8219 },
}

function withPreparedFields(overrides: Partial<BookingFormInput> = {}) {
  const prepared = prepareBookingFields({ ...baseInput, ...overrides })
  assert.equal(prepared.ok, true)
  if (!prepared.ok) throw new Error(prepared.error)
  return prepared.fields
}

test('normalizes Kenyan phone numbers and composes locations consistently', () => {
  assert.equal(normalizeKenyanPhone('0713 616 932'), '254713616932')
  assert.equal(normalizeKenyanPhone('+254 713 616 932'), '254713616932')
  assert.equal(normalizeKenyanPhone('254713616932'), '254713616932')
  assert.equal(composeBookingLocation('  Kilimani  ', '  Yaya Centre  '), 'Kilimani (Near: Yaya Centre)')
  assert.equal(composeBookingLocation('  Kilimani  ', '   '), 'Kilimani')
})

test('prepares canonical booking fields accepted by bo-api', () => {
  const fields = withPreparedFields()
  assert.deepEqual(fields, {
    customer_name: 'Test Customer',
    phone: '254713616932',
    service: 'Electrical Repairs',
    property_type: 'House',
    location: 'Kilimani, Nairobi (Near: Yaya Centre)',
    problem: 'A socket is sparking.\nPreferred date: 2026-12-26\nPreferred time: Morning (8 AM–12 PM)',
    latitude: -1.2921,
    longitude: 36.8219,
  })
  for (const legacy of ['customer_phone', 'description', 'customer_lat', 'customer_lng']) {
    assert.equal(Object.hasOwn(fields, legacy), false)
  }

  const minimal = withPreparedFields({
    landmark: '   ',
    description: '   ',
    appointmentDate: '',
    appointmentTime: '',
    gps: null,
  })
  assert.equal(minimal.location, 'Kilimani, Nairobi')
  assert.equal(minimal.problem, null)
  assert.equal(minimal.latitude, null)
  assert.equal(minimal.longitude, null)
})

test('rejects values that bo-api would reject before consuming Turnstile', () => {
  assert.deepEqual(prepareBookingFields({ ...baseInput, name: '   ' }), {
    ok: false,
    error: 'Please add your name, a valid phone number and your service location.',
  })
  assert.deepEqual(prepareBookingFields({ ...baseInput, phone: '', location: 'Kilimani' }), {
    ok: false,
    error: 'Please add your name, a valid phone number and your service location.',
  })
  assert.deepEqual(prepareBookingFields({ ...baseInput, location: '   ' }), {
    ok: false,
    error: 'Please add your name, a valid phone number and your service location.',
  })
  assert.deepEqual(prepareBookingFields({ ...baseInput, phone: '0713 616' }), {
    ok: false,
    error: 'Enter a valid Kenyan mobile number, e.g. 0713 616 932 or +254 713 616 932.',
  })
  for (const name of ['A', 'N'.repeat(101)]) {
    assert.deepEqual(prepareBookingFields({ ...baseInput, name }), {
      ok: false,
      error: 'Your name must contain 2 to 100 characters.',
    })
  }
  assert.deepEqual(prepareBookingFields({ ...baseInput, location: 'A', landmark: '' }), {
    ok: false,
    error: 'Your location must contain 2 to 200 characters.',
  })
  assert.deepEqual(
    prepareBookingFields({ ...baseInput, location: 'L'.repeat(195), landmark: 'Landmark' }),
    {
      ok: false,
      error: 'Your location must contain 2 to 200 characters.',
    },
  )
  assert.deepEqual(
    prepareBookingFields({ ...baseInput, description: 'D'.repeat(1991), appointmentDate: '2026-12-26' }),
    {
      ok: false,
      error: 'The problem description must be 2,000 characters or fewer.',
    },
  )
})

test('accepts exact server name and location length boundaries', () => {
  assert.equal(withPreparedFields({ name: 'Jo' }).customer_name, 'Jo')
  assert.equal(withPreparedFields({ name: 'N'.repeat(100) }).customer_name.length, 100)
  assert.equal(withPreparedFields({ location: 'AB', landmark: '' }).location, 'AB')
  const location = withPreparedFields({ location: 'L'.repeat(183), landmark: 'Landmark' }).location
  assert.equal(location.length, 200)
})

test('submits booking, stores the tracking session, and uploads photos', async () => {
  const fields = withPreparedFields()
  const photo = new File(['photo'], 'fault.jpg', { type: 'image/jpeg' })
  const calls: string[] = []
  const result = await submitBookingRequest(
    {
      fields,
      photos: [photo],
      bookingTurnstileToken: 'booking-token',
      photoTurnstileToken: 'photo-token',
    },
    {
      createRequest: async (input) => {
        calls.push(`create:${input.turnstileToken}:${input.fields.phone}`)
        return { id: 'request-1', reference: 'BO-12345678', access_token: 'secret-token' }
      },
      storeRequest: (token, request) => {
        calls.push(`store:${token}:${request.id}:${request.reference}`)
      },
      uploadPhotos: async (requestId, token, files, tokenForPhotos) => {
        calls.push(`photos:${requestId}:${token}:${files.length}:${tokenForPhotos}`)
        return ['request-1/photo.jpg']
      },
    },
  )

  assert.deepEqual(result, {
    id: 'request-1',
    reference: 'BO-12345678',
    photoError: null,
    sessionSaved: true,
  })
  assert.deepEqual(calls, [
    'create:booking-token:254713616932',
    'store:secret-token:request-1:BO-12345678',
    'photos:request-1:secret-token:1:photo-token',
  ])
})

test('mocked local end-to-end booking travels through the signed Worker proxy', async () => {
  const fields = withPreparedFields()
  const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'fault.jpg', { type: 'image/jpeg' })
  const secret = 'local-e2e-proxy-signing-secret-32-bytes'
  const workerEnv = {
    ASSETS: { fetch: async () => new Response('asset') },
    SUPABASE_URL: 'https://project.example.test',
    SUPABASE_ANON_KEY: 'anon-key',
    EDGE_PROXY_SIGNING_SECRET: secret,
    ALLOWED_ORIGINS: 'https://app.example.test',
  }
  const originalFetch = globalThis.fetch
  const upstreamActions: string[] = []
  const warnings: unknown[] = []
  const originalWarn = console.warn
  console.warn = (...args: unknown[]) => { warnings.push(args) }
  let session: { token: string; id: string; reference: string } | null = null

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const action = url.pathname.split('/').pop() ?? ''
    const upstream = new Request(url, {
      method: init?.method,
      headers: init?.headers,
      body: init?.body as ArrayBuffer,
    })
    const verified = await verifyProxyRequest(upstream, action, secret, async () => true)
    assert.ok(verified, `Worker signature should verify for ${action}`)
    upstreamActions.push(action)

    if (action === 'submit-service-request') {
      const body = await verified.request.json() as {
        fields: Record<string, unknown>
        turnstile_token: string | null
      }
      assert.deepEqual(body.fields, fields)
      assert.equal(body.turnstile_token, 'booking-token')
      return new Response(JSON.stringify({
        id: '3c4f8c18-4d16-4a4e-a6d7-0f6d7f4a8b21',
        reference: 'BO-LOCAL001',
        access_token: 'local-request-access-token-1234567890',
      }), { status: 201, headers: { 'Content-Type': 'application/json' } })
    }

    if (action === 'upload-request-photo') {
      const form = await verified.request.formData()
      assert.equal(form.get('request_id'), '3c4f8c18-4d16-4a4e-a6d7-0f6d7f4a8b21')
      assert.equal(form.get('access_token'), 'local-request-access-token-1234567890')
      assert.equal(form.get('turnstile_token'), 'photo-token')
      const uploaded = form.get('photo')
      assert.ok(uploaded instanceof File)
      assert.equal(uploaded.name, 'fault.jpg')
      assert.equal(uploaded.size, 4)
      return new Response(JSON.stringify({
        paths: ['3c4f8c18-4d16-4a4e-a6d7-0f6d7f4a8b21/fault.jpg'],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    throw new Error(`Unexpected upstream action: ${action}`)
  }) as typeof fetch

  try {
    const result = await submitBookingRequest(
      {
        fields,
        photos: [photo],
        bookingTurnstileToken: 'booking-token',
        photoTurnstileToken: 'photo-token',
      },
      {
        createRequest: async (input) => {
          const response = await worker.fetch(
            new Request('https://worker.example.test/api/submit-service-request', {
              method: 'POST',
              headers: {
                Origin: 'https://app.example.test',
                'Content-Type': 'application/json',
                'CF-Connecting-IP': '203.0.113.10',
              },
              body: JSON.stringify({
                fields: input.fields,
                turnstile_token: input.turnstileToken,
              }),
            }),
            workerEnv,
          )
          assert.equal(response.status, 201)
          return await response.json() as {
            id: string
            reference: string
            access_token: string
          }
        },
        storeRequest: (token, request) => {
          session = { token, id: request.id, reference: request.reference }
        },
        uploadPhotos: async (requestId, token, files, turnstileToken) => {
          const form = new FormData()
          form.set('request_id', requestId)
          form.set('access_token', token)
          form.set('turnstile_token', turnstileToken)
          for (const file of files) form.append('photo', file, file.name)
          const response = await worker.fetch(
            new Request('https://worker.example.test/api/upload-request-photo', {
              method: 'POST',
              headers: {
                Origin: 'https://app.example.test',
                'CF-Connecting-IP': '203.0.113.10',
              },
              body: form,
            }),
            workerEnv,
          )
          assert.equal(response.status, 200)
          const payload = await response.json() as { paths?: unknown }
          assert.ok(Array.isArray(payload.paths))
          return payload.paths
        },
      },
    )

    assert.deepEqual(result, {
      id: '3c4f8c18-4d16-4a4e-a6d7-0f6d7f4a8b21',
      reference: 'BO-LOCAL001',
      photoError: null,
      sessionSaved: true,
    })
    assert.deepEqual(session, {
      token: 'local-request-access-token-1234567890',
      id: '3c4f8c18-4d16-4a4e-a6d7-0f6d7f4a8b21',
      reference: 'BO-LOCAL001',
    })
    assert.deepEqual(upstreamActions, ['submit-service-request', 'upload-request-photo'])
    assert.equal(warnings.length, 0)
  } finally {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
  }
})

test('a saved booking is confirmed even when local session storage fails', async () => {
  const fields = withPreparedFields()
  let createCalls = 0
  let uploadCalls = 0
  const originalWarn = console.warn
  const warnings: unknown[] = []
  console.warn = (...args: unknown[]) => { warnings.push(args) }
  try {
    const result = await submitBookingRequest(
      {
        fields,
        photos: [new File(['photo'], 'fault.jpg', { type: 'image/jpeg' })],
        bookingTurnstileToken: 'booking-token',
        photoTurnstileToken: 'photo-token',
      },
      {
        createRequest: async () => {
          createCalls += 1
          return { id: 'request-saved', reference: 'BO-SAVED01', access_token: 'secret-token' }
        },
        storeRequest: () => {
          throw new Error('QuotaExceededError')
        },
        uploadPhotos: async () => {
          uploadCalls += 1
          return ['request-saved/photo.jpg']
        },
      },
    )

    assert.deepEqual(result, {
      id: 'request-saved',
      reference: 'BO-SAVED01',
      photoError: null,
      sessionSaved: false,
    })
    assert.equal(createCalls, 1)
    assert.equal(uploadCalls, 1)
    assert.equal(warnings.length, 1)
  } finally {
    console.warn = originalWarn
  }
})

test('photo upload failure leaves the saved booking confirmed with a photo error', async () => {
  const fields = withPreparedFields()
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    const result = await submitBookingRequest(
      {
        fields,
        photos: [new File(['photo'], 'fault.jpg', { type: 'image/jpeg' })],
        bookingTurnstileToken: 'booking-token',
        photoTurnstileToken: 'photo-token',
      },
      {
        createRequest: async () => ({
          id: 'request-photo-fail',
          reference: 'BO-PHOTO01',
          access_token: 'secret-token',
        }),
        storeRequest: () => {},
        uploadPhotos: async () => {
          throw new Error('Upload rejected')
        },
      },
    )

    assert.equal(result.id, 'request-photo-fail')
    assert.equal(result.reference, 'BO-PHOTO01')
    assert.equal(result.sessionSaved, true)
    assert.match(result.photoError ?? '', /Photos could not be attached just now/)
  } finally {
    console.warn = originalWarn
  }
})

test('a failed booking creation rejects without storing or uploading anything', async () => {
  const fields = withPreparedFields()
  let storeCalls = 0
  let uploadCalls = 0
  await assert.rejects(
    submitBookingRequest(
      {
        fields,
        photos: [new File(['photo'], 'fault.jpg', { type: 'image/jpeg' })],
        bookingTurnstileToken: 'booking-token',
        photoTurnstileToken: 'photo-token',
      },
      {
        createRequest: async () => {
          throw new Error('Security check failed. Please complete it again.')
        },
        storeRequest: () => { storeCalls += 1 },
        uploadPhotos: async () => { uploadCalls += 1; return [] },
      },
    ),
    /Security check failed/,
  )
  assert.equal(storeCalls, 0)
  assert.equal(uploadCalls, 0)
})
