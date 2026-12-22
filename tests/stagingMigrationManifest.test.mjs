import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { validateManifest } from '../scripts/validate-staging-migration-manifest.mjs'

const manifest = JSON.parse((await readFile(
  new URL('../docs/staging-migration-history-reconciliation.json', import.meta.url),
  'utf8',
)).replace(/^\uFEFF/, ''))

test('captured staging history has exactly 28 unique entries and preserves unresolved evidence', () => {
  assert.equal(manifest.entries.length, 28)
  assert.equal(new Set(manifest.entries.map((row) => row.version)).size, 28)
  assert.ok(manifest.entries.some((row) => row.mappingStatus === 'unresolved'))
  assert.ok(validateManifest(manifest).some((error) => error.includes('not confidently mapped')))
})

test('history validator rejects represented migrations scheduled for replay', () => {
  const complete = {
    entries: [{
      version: '1', name: 'one', localCandidate: { repository: 'Customer-App', file: 'm1.sql' },
      mappingStatus: 'verified', schemaStatus: 'present', execution: 'replay', dependencies: [],
    }],
    reconciliationMigrations: [],
  }
  assert.ok(validateManifest(complete, () => true).some((error) => error.includes('verified present')))
})

test('history validator enforces dependency order for reconciliation migrations', () => {
  const manifest = {
    entries: [],
    reconciliationMigrations: [
      { repository: 'Customer-App', file: 'second.sql', dependsOn: ['Power Pilot:first.sql'] },
      { repository: 'Power Pilot', file: 'first.sql', dependsOn: [] },
    ],
  }
  assert.ok(validateManifest(manifest).some((error) => error.includes('scheduled before prerequisite')))
})
