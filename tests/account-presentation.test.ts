import assert from 'node:assert/strict'
import test from 'node:test'
import { bookingHistoryState, bookingProgress, contactProfile, orderBookings } from '../src/lib/account-presentation.ts'

test('formats available contact fields and tolerates missing or malformed profiles', () => {
  assert.deepEqual(contactProfile({ name: ' Amina ', phone: null, location: 42 }),
    { name: 'Amina', phone: '', location: '' })
  assert.deepEqual(contactProfile(null), { name: '', phone: '', location: '' })
})

test('orders multiple bookings without changing their references or input', () => {
  const old = { id: 'a', reference: 'BO-A', created_at: '2026-01-01' }
  const recent = { id: 'b', reference: 'BO-B', created_at: '2026-02-01' }
  const input = [old, recent]
  assert.deepEqual(orderBookings(input), [recent, old])
  assert.deepEqual(input, [old, recent])
  assert.deepEqual(orderBookings([]), [])
})

test('shows progress only for known stages', () => {
  assert.equal(bookingProgress('completed'), 100)
  assert.equal(bookingProgress('cancelled'), 0)
  assert.equal(bookingProgress('unrecognized'), null)
})

test('shows loading, failure, empty and refreshed history states distinctly', () => {
  assert.equal(bookingHistoryState(true, false, 2), 'loading')
  assert.equal(bookingHistoryState(false, true, 2), 'error')
  assert.equal(bookingHistoryState(false, false, 0), 'empty')
  assert.equal(bookingHistoryState(false, false, 2), 'ready')
})
