import assert from 'node:assert/strict'
import test from 'node:test'
import {
  proxyCanonicalMessage,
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
