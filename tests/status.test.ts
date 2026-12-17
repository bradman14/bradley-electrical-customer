import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeStatus } from '../src/lib/status.ts'

test('preserves canonical service statuses', () => {
  for (const status of [
    'received',
    'review',
    'assigned',
    'on_the_way',
    'in_progress',
    'completed',
    'cancelled',
  ]) {
    assert.equal(normalizeStatus(status), status)
  }
})

test('normalizes legacy compatibility statuses', () => {
  assert.equal(normalizeStatus('new'), 'received')
  assert.equal(normalizeStatus('accepted'), 'review')
  assert.equal(normalizeStatus('converted'), 'assigned')
  assert.equal(normalizeStatus('rejected'), 'cancelled')
})
