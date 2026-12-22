import assert from 'node:assert/strict'
import test from 'node:test'
import { authRequestError } from '../src/lib/authRequest.ts'

test('returns the authentication provider error without changing it', async () => {
  assert.equal(
    await authRequestError(async () => ({ error: { message: 'Email rate limit exceeded' } }), 'fallback'),
    'Email rate limit exceeded',
  )
})

test('turns a rejected authentication request into a visible fallback', async () => {
  assert.equal(
    await authRequestError(async () => { throw new Error('network unavailable') }, 'Try signing in again.'),
    'Try signing in again.',
  )
})
