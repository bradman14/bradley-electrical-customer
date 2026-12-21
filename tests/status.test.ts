import assert from 'node:assert/strict'
import test from 'node:test'
import { getStatusStageIndex, normalizeStatus } from '../src/lib/status.ts'
import { bookingProgress } from '../src/lib/account-presentation.ts'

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

test('locates known stages and leaves unknown statuses unavailable', () => {
  assert.equal(getStatusStageIndex('received'), 0)
  assert.equal(getStatusStageIndex('accepted'), 1)
  assert.equal(getStatusStageIndex('completed'), 5)
  assert.equal(getStatusStageIndex('unexpected'), -1)
})

test('normalizes legacy compatibility statuses', () => {
  assert.equal(normalizeStatus('new'), 'received')
  assert.equal(normalizeStatus('accepted'), 'review')
  assert.equal(normalizeStatus('converted'), 'assigned')
  assert.equal(normalizeStatus('rejected'), 'cancelled')
})

test('unknown and missing statuses never imply a booking stage', () => {
  for (const status of ['scheduled', 'unexpected', '', null, undefined, 42]) {
    assert.equal(normalizeStatus(status), null)
    assert.equal(getStatusStageIndex(status), -1)
    assert.equal(bookingProgress(status), null)
  }
})

test('legacy status mappings retain their documented stages and closed state', () => {
  for (const [legacy, canonical] of [
    ['new', 'received'], ['accepted', 'review'], ['converted', 'assigned'], ['rejected', 'cancelled'],
  ]) {
    assert.equal(normalizeStatus(legacy), canonical)
    assert.equal(getStatusStageIndex(legacy), getStatusStageIndex(canonical))
  }
  assert.equal(bookingProgress('rejected'), 0)
  assert.equal(bookingProgress('cancelled'), 0)
})

test('canonical booking progress remains unchanged', () => {
  assert.equal(bookingProgress('received'), 17)
  assert.equal(bookingProgress('review'), 33)
  assert.equal(bookingProgress('assigned'), 50)
  assert.equal(bookingProgress('on_the_way'), 67)
  assert.equal(bookingProgress('in_progress'), 83)
  assert.equal(bookingProgress('completed'), 100)
})
