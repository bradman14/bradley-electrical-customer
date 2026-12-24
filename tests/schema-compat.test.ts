import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  CUSTOMER_ACCOUNT_REQUEST_SELECT,
  mapCustomerAccountRequest,
  parseBookingFields,
} from '../supabase/functions/bo-api/_shared/schema-compat.ts'

test('parses canonical production booking fields', () => {
  assert.deepEqual(
    parseBookingFields({
      phone: ' 254713616932 ',
      problem: '  A socket is sparking. ',
      latitude: -1.286389,
      longitude: 36.817223,
    }),
    {
      phone: '254713616932',
      problem: 'A socket is sparking.',
      latitude: -1.286389,
      longitude: 36.817223,
    },
  )
})

test('accepts legacy cached-client aliases while preferring canonical fields', () => {
  assert.deepEqual(
    parseBookingFields({
      customer_phone: ' 254713616932 ',
      description: '  No power. ',
      customer_lat: -1.2,
      customer_lng: 36.8,
    }),
    {
      phone: '254713616932',
      problem: 'No power.',
      latitude: -1.2,
      longitude: 36.8,
    },
  )

  assert.deepEqual(
    parseBookingFields({
      phone: '254700000000',
      customer_phone: '254711111111',
      problem: null,
      description: 'ignored legacy value',
      latitude: null,
      customer_lat: -1.2,
      longitude: 36.8,
      customer_lng: 36.9,
    }),
    {
      phone: '254700000000',
      problem: null,
      latitude: null,
      longitude: 36.8,
    },
  )
})

test('handles missing and malformed booking fields safely', () => {
  assert.deepEqual(
    parseBookingFields({
      phone: 254713616932,
      problem: 42,
    }),
    {
      phone: '',
      problem: null,
      latitude: undefined,
      longitude: undefined,
    },
  )
})

test('maps customer account requests to canonical phone with legacy response alias', () => {
  assert.deepEqual(
    mapCustomerAccountRequest({
      id: 'request-1',
      reference: 'BO-123456',
      phone: '254713616932',
    }),
    {
      id: 'request-1',
      reference: 'BO-123456',
      phone: '254713616932',
      customer_phone: '254713616932',
    },
  )

  assert.deepEqual(
    mapCustomerAccountRequest({
      id: 'request-2',
      customer_phone: '254700000000',
    }),
    {
      id: 'request-2',
      phone: '254700000000',
      customer_phone: '254700000000',
    },
  )

  assert.deepEqual(
    mapCustomerAccountRequest({
      id: 'request-3',
      phone: null,
      customer_phone: 'ignored legacy value',
    }),
    {
      id: 'request-3',
      phone: null,
      customer_phone: null,
    },
  )
  assert.equal(
    CUSTOMER_ACCOUNT_REQUEST_SELECT,
    'id, reference, service, status, created_at, location, customer_name, phone',
  )
})

test('customer app screens use canonical production field names', async () => {
  const [book, booking, track, account, customerApi] = await Promise.all([
    readFile(new URL('../src/screens/Book.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/booking.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/screens/Track.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/screens/CustomerAccount.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/customer-api.ts', import.meta.url), 'utf8'),
  ])

  assert.match(book, /prepareBookingFields\(/)
  assert.match(book, /submitBookingRequest\(/)
  assert.match(booking, /fields: CreateServiceRequestFields = \{[\s\S]*?\bphone,/)
  assert.match(booking, /customer_name:\s*customerName/)
  assert.match(booking, /problem,/)
  assert.match(booking, /\blatitude:\s*input\.gps\?\.lat \?\? null/)
  assert.match(booking, /\blongitude:\s*input\.gps\?\.lng \?\? null/)
  const fieldsBlock = booking.slice(
    booking.indexOf('const fields: CreateServiceRequestFields = {'),
    booking.indexOf('if (!customerName'),
  )
  assert.ok(fieldsBlock.length > 0)
  for (const legacy of ['customer_phone', 'description', 'customer_lat', 'customer_lng']) {
    assert.equal(fieldsBlock.includes(legacy), false, `booking fields still send ${legacy}`)
  }

  assert.ok(
    track.includes(
      ".select('id, reference, service, status, electrician_name, created_at, latitude, longitude')",
    ),
  )
  assert.equal(track.includes('customer_lat'), false)
  assert.equal(track.includes('customer_lng'), false)

  assert.ok(
    account.includes(
      "'id, reference, service, status, created_at, location, customer_name, phone'",
    ),
  )
  assert.equal(account.includes('customer_phone'), false)
  assert.match(customerApi, /export type CreateServiceRequestFields = \{[\s\S]*?\bphone: string[\s\S]*?\bproblem: string \| null[\s\S]*?\blatitude: number \| null[\s\S]*?\blongitude: number \| null/)
})

test('bo-api uses canonical database columns and preserves verified booking ownership', async () => {
  const source = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )

  assert.match(source, /import \{[\s\S]*?parseBookingFields,[\s\S]*?\} from '\.\/_shared\/schema-compat\.ts'/)
  assert.match(source, /const \{[\s\S]*?phone,[\s\S]*?problem,[\s\S]*?latitude,[\s\S]*?longitude,[\s\S]*?\} = parseBookingFields\(fields\)/)
  assert.match(source, /CUSTOMER_ACCOUNT_REQUEST_SELECT/)
  assert.match(source, /requests: requestRows\s*\.slice\(0, 30\)\s*\.map\(mapCustomerAccountRequest\)/)
  assert.match(source, /mapCustomerAccountRequest/)

  const submitStart = source.indexOf('async function handleServiceRequestSubmit')
  const messagesStart = source.indexOf('async function handleCustomerMessages')
  assert.ok(submitStart > 0 && messagesStart > submitStart)
  const submitHandler = source.slice(submitStart, messagesStart)
  assert.match(submitHandler, /getAdminClient\(\)/)
  assert.match(submitHandler, /supabase\.auth\.getUser\(customerJwt\)/)
  assert.match(submitHandler, /customer_user_id:\s*customerUser\?\.id \?\? null/)
  assert.match(submitHandler, /customer_email:\s*customerUser\?\.email \?\? null/)

  const insertStart = submitHandler.indexOf('.insert({')
  assert.ok(insertStart >= 0)
  const insertBlock = submitHandler.slice(insertStart, submitHandler.indexOf('})', insertStart))
  for (const column of ['phone', 'problem', 'latitude', 'longitude']) {
    assert.match(insertBlock, new RegExp(`\\b${column}[,:]`))
  }
  for (const legacy of ['customer_phone', 'description', 'customer_lat', 'customer_lng']) {
    assert.equal(
      insertBlock.includes(legacy),
      false,
      `bo-api booking insert still references legacy column ${legacy}`,
    )
  }
  for (const legacy of ['fields.customer_phone', 'fields.description', 'fields.customer_lat', 'fields.customer_lng']) {
    assert.equal(
      submitHandler.includes(legacy),
      false,
      `bo-api booking parser still references ${legacy}`,
    )
  }
})

test('bo-api claims requests through the atomic ownership RPC and rejects unverified accounts', async () => {
  const source = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )

  const claimStart = source.indexOf('async function handleClaimCustomerRequest')
  const accountStart = source.indexOf('async function handleCustomerAccount')
  assert.ok(claimStart > 0 && accountStart > claimStart)
  const claimHandler = source.slice(claimStart, accountStart)

  assert.match(claimHandler, /supabase\.rpc\(\s*'bo_edge_claim_customer_request'/)
  assert.match(claimHandler, /p_request_id:\s*credentials\.requestId/)
  assert.match(claimHandler, /p_access_token:\s*credentials\.token/)
  assert.match(claimHandler, /p_user_id:\s*user\.id/)
  assert.match(claimHandler, /if \(!user\.email_confirmed_at\)/)
  assert.match(claimHandler, /code === 'PT409'/)
  assert.match(claimHandler, /code === 'PT403'/)
  assert.match(claimHandler, /code === 'PT404'/)
  assert.doesNotMatch(claimHandler, /\.from\('service_requests'\)\s*\.update\(/)
  assert.doesNotMatch(claimHandler, /body\.customer_(?:id|email)|body\.email/)
})

test('customer account email matching is exact and never treats address characters as wildcards', async () => {
  const source = await readFile(
    new URL('../supabase/functions/bo-api/index.ts', import.meta.url),
    'utf8',
  )

  const accountStart = source.indexOf('async function handleCustomerAccount')
  const tokenStart = source.indexOf('TOKEN GENERATION')
  assert.ok(accountStart > 0 && tokenStart > accountStart)
  const accountHandler = source.slice(accountStart, tokenStart)

  assert.match(accountHandler, /\.eq\('customer_email', email\)/)
  assert.doesNotMatch(accountHandler, /\.ilike\(\s*'customer_email'/)
  assert.doesNotMatch(accountHandler, /body\.email|body\.customer_email/)
  assert.match(accountHandler, /user\.email_confirmed_at/)
  assert.match(accountHandler, /user\.email\?\.trim\(\)\.toLowerCase\(\)/)
  assert.match(
    accountHandler,
    /if \(email && ownedCustomerIds\.length > 0\)[\s\S]*?\.in\('customer_id', ownedCustomerIds\)\s*\.is\('customer_user_id', null\)\s*\.is\('customer_email', null\)/,
  )
})
