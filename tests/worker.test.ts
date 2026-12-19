import assert from 'node:assert/strict'
import test from 'node:test'
import worker from '../src/worker.ts'
import { verifyProxyRequest } from '../supabase/functions/bo-api/_shared/edge-proxy-auth.ts'
import {
  MAX_JSON_BODY_BYTES,
  MAX_PHOTO_BODY_BYTES,
} from '../supabase/functions/bo-api/_shared/request-limits.ts'

const env = {
  ASSETS: { fetch: async () => new Response('asset') },
  SUPABASE_URL: 'https://project.example.test',
  SUPABASE_ANON_KEY: 'anon-key',
  EDGE_PROXY_SIGNING_SECRET: 'unit-test-proxy-signing-secret-32-bytes',
  ALLOWED_ORIGINS: 'https://app.example.test',
}

type FetchCall = {
  url: string
  init?: RequestInit
}

async function withFetchStub(run: (calls: FetchCall[]) => Promise<void>) {
  const originalFetch = globalThis.fetch
  const calls: FetchCall[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return new Response('{"ok":true}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  try {
    await run(calls)
  } finally {
    globalThis.fetch = originalFetch
  }
}

function streamRequest(
  url: string,
  chunks: Uint8Array[],
  headers: HeadersInit = {},
) {
  let index = 0
  let pulls = 0
  let cancels = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1
      if (index < chunks.length) {
        controller.enqueue(chunks[index++])
      } else {
        controller.close()
      }
    },
    cancel() {
      cancels += 1
    },
  })
  const request = new Request(url, {
    method: 'POST',
    headers,
    body: stream,
    duplex: 'half',
  } as RequestInit & { duplex: 'half' })
  return {
    request,
    getPulls: () => pulls,
    getCancels: () => cancels,
  }
}

test('forwards an allowed JSON action with a valid signature', async () => {
  await withFetchStub(async (calls) => {
    const response = await worker.fetch(
      new Request('https://worker.example.test/api/customer-messages', {
        method: 'POST',
        headers: {
          Origin: 'https://app.example.test',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
          Authorization: 'Bearer customer-session',
          'X-Forwarded-For': '198.51.100.200',
          'X-Real-IP': '198.51.100.201',
        },
        body: '{"action":"list"}',
      }),
      env,
    )

    assert.equal(response.status, 200)
    assert.equal(calls.length, 1)
    assert.equal(
      calls[0].url,
      'https://project.example.test/functions/v1/bo-api/customer-messages',
    )
    const headers = new Headers(calls[0].init?.headers)
    assert.equal(headers.get('apikey'), 'anon-key')
    assert.equal(headers.get('Authorization'), 'Bearer customer-session')
    assert.equal(headers.get('Content-Type'), 'application/json')
    assert.equal(headers.get('X-BO-Client-IP'), '203.0.113.10')
    assert.equal(headers.get('X-Forwarded-For'), null)
    assert.equal(headers.get('X-Real-IP'), null)
    assert.match(headers.get('X-BO-Proxy-Signature') ?? '', /^[0-9a-f]{64}$/)
    assert.equal(
      new TextDecoder().decode(calls[0].init?.body as ArrayBuffer),
      '{"action":"list"}',
    )
  })
})

test('Worker-generated HMAC headers are accepted by Edge verification', async () => {
  await withFetchStub(async (calls) => {
    const response = await worker.fetch(
      new Request('https://worker.example.test/api/customer-messages', {
        method: 'POST',
        headers: {
          Origin: 'https://app.example.test',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
          Authorization: 'Bearer customer-session',
        },
        body: '{"action":"list"}',
      }),
      env,
    )
    assert.equal(response.status, 200)
    assert.equal(calls.length, 1)

    const forwarded = new Request(calls[0].url, {
      method: 'POST',
      headers: new Headers(calls[0].init?.headers),
      body: calls[0].init?.body as ArrayBuffer,
    })
    const verified = await verifyProxyRequest(
      forwarded,
      'customer-messages',
      env.EDGE_PROXY_SIGNING_SECRET,
      async () => true,
    )
    assert.ok(verified)
    assert.equal(verified.clientIp, '203.0.113.10')
    assert.equal(verified.request.headers.get('Content-Type'), 'application/json')
    assert.equal(verified.request.headers.get('Authorization'), 'Bearer customer-session')
    assert.equal(verified.request.headers.get('apikey'), 'anon-key')
    assert.equal(await verified.request.text(), '{"action":"list"}')
  })
})

test('rejects an oversized streamed JSON request without Content-Length', async () => {
  await withFetchStub(async (calls) => {
    const payload = new Uint8Array(MAX_JSON_BODY_BYTES + 1)
    payload.fill(120)
    const { request, getCancels } = streamRequest(
      'https://worker.example.test/api/submit-service-request',
      [payload],
      {
        Origin: 'https://app.example.test',
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.10',
      },
    )
    assert.equal(request.headers.get('content-length'), null)

    const response = await worker.fetch(request, env)
    assert.equal(response.status, 413)
    assert.equal(calls.length, 0)
    assert.ok(getCancels() > 0)
    const body = await response.json() as { error?: string }
    assert.equal(body.error, 'The request body is too large.')
  })
})

test('allows a photo upload body larger than the JSON limit', async () => {
  await withFetchStub(async (calls) => {
    const payload = new Uint8Array(MAX_JSON_BODY_BYTES + 1024)
    payload.fill(120)
    const { request } = streamRequest(
      'https://worker.example.test/api/upload-request-photo',
      [payload],
      {
        Origin: 'https://app.example.test',
        'Content-Type': 'multipart/form-data; boundary=test',
        'CF-Connecting-IP': '203.0.113.10',
      },
    )

    const response = await worker.fetch(request, env)
    assert.equal(response.status, 200)
    assert.equal(calls.length, 1)
    const forwardedBody = calls[0].init?.body
    assert.ok(forwardedBody instanceof ArrayBuffer)
    assert.equal(forwardedBody.byteLength, payload.byteLength)
  })
})

test('rejects a photo upload declared over the photo limit before reading body', async () => {
  await withFetchStub(async (calls) => {
    const chunks = Array.from({ length: 10 }, () => new Uint8Array(1))
    const { request, getPulls, getCancels } = streamRequest(
      'https://worker.example.test/api/upload-request-photo',
      chunks,
      {
        Origin: 'https://app.example.test',
        'Content-Type': 'multipart/form-data; boundary=test',
        'CF-Connecting-IP': '203.0.113.10',
        'Content-Length': String(MAX_PHOTO_BODY_BYTES + 1),
      },
    )

    const response = await worker.fetch(request, env)
    assert.equal(response.status, 413)
    assert.equal(calls.length, 0)
    assert.equal(getPulls(), 0)
    assert.ok(getCancels() > 0)
    const body = await response.json() as { error?: string }
    assert.equal(body.error, 'Photo uploads are too large. Each image must be 5 MB or less.')
  })
})

test('rejects an undersized proxy signing secret with a controlled error', async () => {
  await withFetchStub(async (calls) => {
    const response = await worker.fetch(
      new Request('https://worker.example.test/api/customer-account', {
        method: 'POST',
        headers: {
          Origin: 'https://app.example.test',
          'CF-Connecting-IP': '203.0.113.10',
        },
      }),
      { ...env, EDGE_PROXY_SIGNING_SECRET: 'short' },
    )
    assert.equal(response.status, 503)
    assert.equal(calls.length, 0)
  })
})
