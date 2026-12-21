import assert from 'node:assert/strict'
import test from 'node:test'
import { documentBalance, documentReference, documentHistoryState } from '../src/lib/document-presentation.ts'

test('shows the correct document reference without inventing missing values', () => {
  const doc = { quote_number: 'QT-1', invoice_number: 'INV-1' }
  assert.equal(documentReference('quotation', doc), 'QT-1')
  assert.equal(documentReference('invoice', doc), 'INV-1')
  assert.equal(documentReference('invoice', {}), 'Reference unavailable')
})

test('distinguishes loading, failed refresh, empty and populated histories', () => {
  assert.equal(documentHistoryState(true, false, 2), 'loading')
  assert.equal(documentHistoryState(false, true, 2), 'error')
  assert.equal(documentHistoryState(false, false, 0), 'empty')
  assert.equal(documentHistoryState(false, false, 2), 'ready')
})

test('balances use recorded payments and preserve unknown values', () => {
  assert.equal(documentBalance(100, 35), 65)
  assert.equal(documentBalance(100, 120), 0)
  assert.equal(documentBalance(100, undefined), null)
})
