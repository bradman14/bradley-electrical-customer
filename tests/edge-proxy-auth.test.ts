import assert from 'node:assert/strict'
import test from 'node:test'
import {
  inspectProxyHeaders,
  proxyCanonicalMessage,
  sanitizeLegacyRequest,
  sha256Hex,
  verifyProxyRequest,
} from '../supabase/functions/bo-api/_shared/edge-proxy-auth.ts'

const secret = 'unit-test-proxy-signing-secret-32-bytes'
const clientIp = '203.0.113.14'

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function signedRequest(action: string, bodyText: string, timestamp = String(Math.floor(Date.now() / 1000))) {
  const nonce = crypto.randomUUID()
  const body = new TextEncoder().encode(bodyText)
  const bodyHash = await sha256Hex(body)
  const message = proxyCanonicalMessage('POST', action, timestamp, nonce, clientIp, bodyHash)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = hex(new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)),
  ))

  return new Request(`https://api.example.test/functions/v1/bo-api/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer customer-session',
      apikey: 'anon-key',
      'X-BO-Proxy-Time': timestamp,
      'X-BO-Proxy-Nonce': nonce,
      'X-BO-Client-IP': clientIp,
      'X-BO-Proxy-Signature': signature,
      'X-Forwarded-For': '198.51.100.200',
    },
    body: bodyText,
  })
}

test('canonical message uses the required six newline-separated fields', () => {
  assert.equal(
    proxyCanonicalMessage('post', 'customer-messages', '1234567890', 'nonce', clientIp, 'abc'),
    `POST\ncustomer-messages\n1234567890\nnonce\n${clientIp}\nabc`,
  )
})

test('verifies a signed request and replaces untrusted IP headers', async () => {
  const request = await signedRequest('customer-messages', '{"action":"list"}')
  const verified = await verifyProxyRequest(request, 'customer-messages', secret, async () => true)

  assert.ok(verified)
  assert.equal(verified.clientIp, clientIp)
  assert.equal(verified.request.headers.get('X-BO-Verified-Client-IP'), clientIp)
  assert.equal(verified.request.headers.get('CF-Connecting-IP'), clientIp)
  assert.equal(verified.request.headers.get('X-Forwarded-For'), null)
  assert.equal(verified.request.headers.get('X-BO-Proxy-Signature'), null)
  assert.equal(verified.request.headers.get('Content-Type'), 'application/json')
  assert.equal(verified.request.headers.get('Authorization'), 'Bearer customer-session')
  assert.equal(verified.request.headers.get('apikey'), 'anon-key')
})

test('classifies missing, partial and malformed proxy headers before body handling', () => {
  const now = Math.floor(Date.now() / 1000)
  const baseHeaders = {
    'X-BO-Proxy-Time': String(now),
    'X-BO-Proxy-Nonce': crypto.randomUUID(),
    'X-BO-Client-IP': clientIp,
    'X-BO-Proxy-Signature': 'a'.repeat(64),
  }
  const makeRequest = (headers: Record<string, string>) =>
    new Request('https://api.example.test/functions/v1/bo-api/customer-messages', {
      method: 'POST',
      headers,
      body: '{}',
    })

  assert.equal(inspectProxyHeaders(makeRequest({}), now).kind, 'none')
  assert.equal(inspectProxyHeaders(makeRequest(baseHeaders), now).kind, 'valid')

  for (const name of Object.keys(baseHeaders)) {
    const partial = { ...baseHeaders }
    delete partial[name as keyof typeof partial]
    assert.equal(inspectProxyHeaders(makeRequest(partial), now).kind, 'invalid')
  }

  const malformedCases: Record<string, string>[] = [
    { 'X-BO-Proxy-Time': '123' },
    { 'X-BO-Proxy-Time': String(now - 120) },
    { 'X-BO-Proxy-Nonce': 'not-a-nonce' },
    { 'X-BO-Client-IP': 'not-an-ip' },
    { 'X-BO-Client-IP': '203.0.113.14, 198.51.100.1' },
    { 'X-BO-Client-IP': '999.0.113.14' },
    { 'X-BO-Proxy-Signature': 'A'.repeat(64) },
    { 'X-BO-Proxy-Signature': 'abc123' },
  ]
  for (const override of malformedCases) {
    assert.equal(
      inspectProxyHeaders(makeRequest({ ...baseHeaders, ...override }), now).kind,
      'invalid',
      JSON.stringify(override),
    )
  }

  assert.equal(
    inspectProxyHeaders(
      makeRequest({ ...baseHeaders, 'X-BO-Client-IP': '2001:db8::1' }),
      now,
    ).kind,
    'valid',
  )
})

test('rejects a body changed after it was signed', async () => {
  const signed = await signedRequest('customer-messages', '{"action":"list"}')
  const altered = new Request(signed.url, {
    method: 'POST',
    headers: signed.headers,
    body: '{"action":"send","body":"tampered"}',
  })

  const verified = await verifyProxyRequest(altered, 'customer-messages', secret, async () => true)
  assert.equal(verified, null)
})

test('rejects a replayed nonce', async () => {
  const request = await signedRequest('customer-messages', '{"action":"list"}')
  const consumed = new Set<string>()
  const consumeNonce = async (nonceHash: string) => {
    if (consumed.has(nonceHash)) return false
    consumed.add(nonceHash)
    return true
  }

  const first = await verifyProxyRequest(request.clone(), 'customer-messages', secret, consumeNonce)
  const replay = await verifyProxyRequest(request.clone(), 'customer-messages', secret, consumeNonce)

  assert.ok(first)
  assert.equal(replay, null)
})

test('rejects timestamps outside the allowed clock window', async () => {
  const oldTimestamp = String(Math.floor(Date.now() / 1000) - 120)
  const request = await signedRequest('customer-messages', '{"action":"list"}', oldTimestamp)
  const verified = await verifyProxyRequest(request, 'customer-messages', secret, async () => true)
  assert.equal(verified, null)
})

test('rejects malformed proxy headers without reading the request body', async () => {
  const request = new Request('https://api.example.test/functions/v1/bo-api/customer-messages', {
    method: 'POST',
    headers: {
      'X-BO-Proxy-Time': String(Math.floor(Date.now() / 1000)),
      'X-BO-Proxy-Nonce': crypto.randomUUID(),
      'X-BO-Client-IP': clientIp,
      'X-BO-Proxy-Signature': 'not-a-valid-signature',
    },
    body: '{"action":"list"}',
  })
  const reader = request.body!.getReader()

  const verified = await verifyProxyRequest(request, 'customer-messages', secret, async () => true)
  assert.equal(verified, null)

  reader.releaseLock()
  assert.equal(await request.text(), '{"action":"list"}')
})

test('verifies pre-read body bytes and preserves the request body', async () => {
  const request = await signedRequest('customer-messages', '{"action":"list"}')
  const bodyBytes = await request.clone().arrayBuffer()
  const verified = await verifyProxyRequest(
    request,
    'customer-messages',
    secret,
    async () => true,
    Math.floor(Date.now() / 1000),
    bodyBytes,
  )

  assert.ok(verified)
  assert.equal(await verified.request.text(), '{"action":"list"}')
})

test('strips untrusted IP and internal headers from legacy requests', async () => {
  const request = new Request('https://api.example.test/functions/v1/bo-api/customer-messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer legacy-session',
      apikey: 'legacy-anon-key',
      'CF-Connecting-IP': '198.51.100.10',
      'X-Forwarded-For': '198.51.100.11',
      'X-Real-IP': '198.51.100.12',
      'X-BO-Verified-Client-IP': '198.51.100.13',
      'X-BO-Proxy-Time': '123',
      Forwarded: 'for=198.51.100.14',
      'True-Client-IP': '198.51.100.15',
    },
    body: '{"action":"list"}',
  })

  const sanitized = sanitizeLegacyRequest(request)
  assert.equal(sanitized.headers.get('CF-Connecting-IP'), null)
  assert.equal(sanitized.headers.get('X-Forwarded-For'), null)
  assert.equal(sanitized.headers.get('X-Real-IP'), null)
  assert.equal(sanitized.headers.get('Forwarded'), null)
  assert.equal(sanitized.headers.get('True-Client-IP'), null)
  assert.equal(sanitized.headers.get('X-BO-Verified-Client-IP'), null)
  assert.equal(sanitized.headers.get('X-BO-Proxy-Time'), null)
  assert.equal(sanitized.headers.get('Content-Type'), 'application/json')
  assert.equal(sanitized.headers.get('Authorization'), 'Bearer legacy-session')
  assert.equal(sanitized.headers.get('apikey'), 'legacy-anon-key')
  assert.equal(await sanitized.text(), '{"action":"list"}')
})
