import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  ACTION_CONFIG,
  getActionConfig,
  isCustomerAction,
  MAX_JSON_BODY_BYTES,
  MAX_PHOTO_BODY_BYTES,
  RATE_LIMIT_SCOPES,
  readLimitedBody,
  RequestBodyError,
} from '../supabase/functions/bo-api/_shared/request-limits.ts'

function streamRequest(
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
  const request = new Request('https://api.example.test/test', {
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

async function assertBodyError(
  promise: Promise<ArrayBuffer>,
  code: RequestBodyError['code'],
) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof RequestBodyError)
    assert.equal(error.code, code)
    return true
  })
}

test('maps every customer action to one required rate-limit scope', () => {
  assert.deepEqual([...RATE_LIMIT_SCOPES], [
    'booking_ip',
    'photo_ip',
    'access_token_ip',
    'message_ip',
    'customer_claim_ip',
    'customer_account_ip',
  ])
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(ACTION_CONFIG).map(([action, config]) => [action, config.scope]),
    ),
    {
      'submit-service-request': 'booking_ip',
      'upload-request-photo': 'photo_ip',
      'issue-access-token': 'access_token_ip',
      'customer-messages': 'message_ip',
      'claim-customer-request': 'customer_claim_ip',
      'customer-account': 'customer_account_ip',
    },
  )
  assert.equal(getActionConfig('unknown-action'), null)
  assert.equal(isCustomerAction('customer-account'), true)
  assert.equal(isCustomerAction('message_token'), false)
})

test('applies smaller JSON limits and a larger photo upload limit', () => {
  for (const [action, config] of Object.entries(ACTION_CONFIG)) {
    if (action === 'upload-request-photo') {
      assert.equal(config.maxBodyBytes, MAX_PHOTO_BODY_BYTES)
      assert.ok(config.maxBodyBytes > MAX_JSON_BODY_BYTES)
    } else {
      assert.equal(config.maxBodyBytes, MAX_JSON_BODY_BYTES)
    }
  }
})

test('Edge Function does not trust direct-request client IP headers', async () => {
  const source = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )
  for (const header of [
    'CF-Connecting-IP',
    'X-Forwarded-For',
    'X-Real-IP',
    'Forwarded',
    'True-Client-IP',
  ]) {
    assert.equal(source.includes(header), false, `index.ts must not read ${header}`)
  }
  assert.ok(source.includes('sanitizeLegacyRequest(req)'))
  assert.ok(source.includes('inspectProxyHeaders('))
})

test('Edge router rejects unknown actions and malformed proxy headers before reading bodies', async () => {
  const source = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )
  const routerStart = source.indexOf('MAIN API ROUTER')
  assert.ok(routerStart > 0)
  const router = source.slice(routerStart)
  const unknownActionCheck = router.indexOf('if (!resolvedAction)')
  const proxyInspection = router.indexOf('inspectProxyHeaders(')
  const bodyRead = router.indexOf('await readLimitedBody(')
  const proxyHeaderRejection = router.indexOf("proxyInspection.kind === 'invalid'")
  const legacyBranch = router.indexOf("proxyInspection.kind === 'none'")
  const legacyLog = router.indexOf('bo-api legacy direct request')

  assert.ok(unknownActionCheck > 0)
  assert.ok(proxyInspection > unknownActionCheck)
  assert.ok(proxyHeaderRejection > proxyInspection)
  assert.ok(legacyBranch > proxyHeaderRejection)
  assert.ok(legacyLog > legacyBranch)
  assert.ok(bodyRead > proxyHeaderRejection)
})

test('Worker and Edge allowed origins stay consistent without wildcards', async () => {
  const workerConfig = await readFile(
    new URL('../wrangler.jsonc', import.meta.url),
    'utf8',
  )
  const edgeSource = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )

  const workerMatch = workerConfig.match(/"ALLOWED_ORIGINS"\s*:\s*"([^"]*)"/)
  assert.ok(workerMatch)
  const workerOrigins = workerMatch[1]
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  const edgeMatch = edgeSource.match(
    /const ALLOWED_ORIGINS = new Set\(\[([\s\S]*?)\]\)/,
  )
  assert.ok(edgeMatch)
  const edgeOrigins = [...edgeMatch[1].matchAll(/'([^']+)'/g)].map(
    (match) => match[1],
  )

  assert.deepEqual([...workerOrigins].sort(), [...edgeOrigins].sort())
  for (const origin of [...workerOrigins, ...edgeOrigins]) {
    assert.equal(origin.includes('*'), false, `wildcard origin not allowed: ${origin}`)
  }
  for (const requiredOrigin of [
    'https://bradley-electrical.bradleyodindo.workers.dev',
    'https://bradley-electrical-customer.bradleyodindo.workers.dev',
    'https://app.boelectrical',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
  ]) {
    assert.ok(workerOrigins.includes(requiredOrigin), `missing origin ${requiredOrigin}`)
  }
})

test('Edge Turnstile hostname defaults stay consistent with documentation', async () => {
  const edgeSource = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )
  const turnstileDocs = await readFile(
    new URL('../docs/turnstile-setup.md', import.meta.url),
    'utf8',
  )

  const edgeDefaultMatch = edgeSource.match(
    /Deno\.env\.get\('TURNSTILE_HOSTNAMES'\)\s*\?\?\s*'([^']*)'/,
  )
  assert.ok(edgeDefaultMatch)
  const edgeDefaults = edgeDefaultMatch[1]
    .split(',')
    .map((hostname) => hostname.trim())
    .filter(Boolean)

  const widgetSection = turnstileDocs.match(
    /## Widget configuration([\s\S]*?)## /,
  )
  assert.ok(widgetSection)
  const documentedHosts = [...widgetSection[1].matchAll(/^- `([^`]+)`/gm)].map(
    (match) => match[1],
  )

  const expectedHosts = [
    'bradley-electrical.bradleyodindo.workers.dev',
    'bradley-electrical-customer.bradleyodindo.workers.dev',
    'app.boelectrical',
  ]
  assert.deepEqual([...edgeDefaults].sort(), [...expectedHosts].sort())
  assert.deepEqual([...documentedHosts].sort(), [...expectedHosts].sort())
  for (const hostname of edgeDefaults) {
    assert.equal(hostname.includes('*'), false, `wildcard hostname not allowed: ${hostname}`)
    assert.notEqual(hostname, 'localhost')
    assert.notEqual(hostname, 'capacitor://localhost')
  }
  assert.ok(
    turnstileDocs.includes(
      'bradley-electrical.bradleyodindo.workers.dev,app.boelectrical,bradley-electrical-customer.bradleyodindo.workers.dev',
    ),
  )
})

test('SQL rate-limit constraint and RPC validation match the application scopes', async () => {
  const migration = await readFile(
    new URL(
      '../supabase/migrations/20261218190000_production_edge_api_prerequisites.sql',
      import.meta.url,
    ),
    'utf8',
  )
  const quoted = (block: string) =>
    [...block.matchAll(/'([^']+)'/g)].map((match) => match[1])
  const expectedScopes = [...RATE_LIMIT_SCOPES]

  const constraintScopes = [
    ...migration.matchAll(/scope\s+in\s*\(([^)]*)\)/gi),
  ].map((match) => quoted(match[1]))
  assert.equal(constraintScopes.length, 2)
  for (const scopes of constraintScopes) {
    assert.deepEqual(scopes, expectedScopes)
  }

  const cleanupMatch = migration.match(
    /where\s+scope\s+not\s+in\s*\(([^)]*)\)/i,
  )
  assert.ok(cleanupMatch)
  assert.deepEqual(quoted(cleanupMatch[1]), expectedScopes)

  const rpcValidationMatch = migration.match(
    /v_check\.scope\s+not\s+in\s*\(([^)]*)\)/i,
  )
  assert.ok(rpcValidationMatch)
  assert.deepEqual(quoted(rpcValidationMatch[1]), expectedScopes)

  assert.deepEqual(
    new Set(Object.values(ACTION_CONFIG).map((config) => config.scope)),
    new Set(expectedScopes),
  )
  assert.equal(migration.includes('message_token'), false)
  assert.equal(migration.includes('photo_token'), false)
})

test('reads a streamed body when Content-Length is absent', async () => {
  const chunks = [new TextEncoder().encode('abc'), new TextEncoder().encode('defg')]
  const { request } = streamRequest(chunks)
  assert.equal(request.headers.get('content-length'), null)

  const body = await readLimitedBody(request, 7)
  assert.equal(new TextDecoder().decode(body), 'abcdefg')
})

test('accepts a streamed body exactly at the limit', async () => {
  const { request } = streamRequest([new TextEncoder().encode('1234'), new TextEncoder().encode('5678')])
  const body = await readLimitedBody(request, 8)
  assert.equal(new TextDecoder().decode(body), '12345678')
})

test('rejects a declared Content-Length over the limit without reading the stream', async () => {
  const { request, getPulls, getCancels } = streamRequest(
    [new TextEncoder().encode('1234')],
    { 'Content-Length': '16' },
  )
  assert.equal(request.headers.get('content-length'), '16')
  await assertBodyError(readLimitedBody(request, 8), 'too_large')
  assert.equal(getPulls(), 0)
  assert.ok(getCancels() > 0, 'expected the unread request stream to be cancelled')
})

test('rejects malformed Content-Length safely', async () => {
  const { request } = streamRequest(
    [new TextEncoder().encode('1234')],
    { 'Content-Length': 'not-a-number' },
  )
  await assertBodyError(readLimitedBody(request, 8), 'invalid_content_length')
})

test('rejects a streamed body with no Content-Length once actual bytes exceed the limit', async () => {
  const encoder = new TextEncoder()
  const chunks = Array.from({ length: 10 }, () => encoder.encode('1234'))
  const { request, getPulls, getCancels } = streamRequest(chunks)

  await assertBodyError(readLimitedBody(request, 8), 'too_large')
  assert.ok(getPulls() < chunks.length, `expected early cancellation, got ${getPulls()} pulls`)
  assert.ok(getCancels() > 0, 'expected the overflowing stream to be cancelled')
})

test('counts actual streamed bytes even when Content-Length is smaller', async () => {
  const chunks = [new TextEncoder().encode('1234'), new TextEncoder().encode('5678')]
  const { request } = streamRequest(chunks, { 'Content-Length': '4' })
  await assertBodyError(readLimitedBody(request, 6), 'too_large')
})

test('handles an empty body without Content-Length', async () => {
  const request = new Request('https://api.example.test/test', { method: 'POST' })
  const body = await readLimitedBody(request, 8)
  assert.equal(body.byteLength, 0)
})
