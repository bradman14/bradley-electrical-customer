import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeMessages } from '../src/lib/message-order.ts'

test('merges refreshed and sent messages without duplicating IDs', () => {
  const first = { id: 'a', created_at: '2026-01-01T10:00:00Z', body: 'Hello' }
  const second = { id: 'b', created_at: '2026-01-01T10:01:00Z', body: 'Reply' }
  assert.deepEqual(mergeMessages([second, first], [second]), [first, second])
})

test('orders equal timestamps by ID and respects time offsets', () => {
  const a = { id: 'a', created_at: '2026-01-01T10:00:00Z' }
  const b = { id: 'b', created_at: '2026-01-01T11:00:00+01:00' }
  const c = { id: 'c', created_at: '2026-01-01T10:01:00Z' }
  assert.deepEqual(mergeMessages([c, b, a]), [a, b, c])
})
