import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { validateForwardAllowlist } from '../scripts/validate-staging-forward-allowlist.mjs'

const manifestPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/STAGING_FORWARD_ONLY_ALLOWLIST.json')
const manifest = JSON.parse((await readFile(manifestPath, 'utf8')).replace(/^\uFEFF/, ''))

test('validates each candidate SQL checksum while keeping the 28 historical rows on HOLD', async () => {
  assert.deepEqual(await validateForwardAllowlist(manifest), [])
})

test('rejects altered SQL and any attempt to mark or replay unknown history', async () => {
  const altered = structuredClone(manifest)
  altered.steps[0].sha256 = '0'.repeat(64)
  altered.historicalRows.mayMarkApplied = true
  const errors = await validateForwardAllowlist(altered)
  assert.ok(errors.some((error) => error.includes('checksum mismatch')))
  assert.ok(errors.some((error) => error.includes('must remain untouched')))
})
