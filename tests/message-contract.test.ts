import assert from 'node:assert/strict'
import test from 'node:test'
import { mapCustomerMessage } from '../src/lib/message-contract.ts'

test('normalizes Power Pilot admin messages to the Customer-App business sender', () => {
  assert.deepEqual(mapCustomerMessage({
    id: 'message-1', sender: 'admin', body: 'We are on the way.', created_at: '2026-12-22T08:00:00Z',
  }), {
    id: 'message-1', sender: 'business', body: 'We are on the way.', created_at: '2026-12-22T08:00:00Z',
  })
})

test('preserves customer messages and rejects malformed senders or payloads', () => {
  assert.equal(mapCustomerMessage({ id: 'message-2', sender: 'customer', body: 'Thanks', created_at: '2026-12-22T08:01:00Z' })?.sender, 'customer')
  assert.equal(mapCustomerMessage({ id: 'message-3', sender: 'system', body: 'Notice', created_at: '2026-12-22T08:01:00Z' }), null)
  assert.equal(mapCustomerMessage(null), null)
})
