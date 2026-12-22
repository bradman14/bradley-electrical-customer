import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageRoot = path.join(repoRoot, 'release-packages', 'staging-bo-api')
const manifest = JSON.parse(await readFile(path.join(packageRoot, 'MANIFEST.json'), 'utf8'))

test('staging bo-api package matches current source and includes only deployment files', async () => {
  assert.equal(manifest.targetProjectRef, 'lmvxwdienyzdkrghoumd')
  assert.equal(manifest.deploymentPerformed, false)
  assert.equal(manifest.runtimeDependency, 'npm:@supabase/supabase-js@2.119.0')
  assert.ok(manifest.files.some((file) => file.path === 'supabase/config.toml'))

  for (const file of manifest.files) {
    const packagedPath = path.join(packageRoot, file.path)
    const actualHash = createHash('sha256').update(await readFile(packagedPath)).digest('hex')
    assert.equal(actualHash, file.sha256, `${file.path} checksum mismatch`)
    if (file.path.startsWith('supabase/functions/bo-api/')) {
      const sourcePath = path.join(repoRoot, file.path)
      const sourceHash = createHash('sha256').update(await readFile(sourcePath)).digest('hex')
      assert.equal(actualHash, sourceHash, `${file.path} is stale relative to the current source`)
    }
  }

  const config = await readFile(path.join(packageRoot, 'supabase', 'config.toml'), 'utf8')
  const checklist = await readFile(path.join(packageRoot, 'CONFIGURATION_CHECKLIST.md'), 'utf8')
  assert.match(config, /\[functions\.bo-api\]\s+verify_jwt = false/)
  for (const name of ['RATE_LIMIT_HMAC_SECRET', 'TURNSTILE_SECRET', 'EDGE_PROXY_SIGNING_SECRET', 'SUPABASE_ANON_KEY', 'VITE_BO_API_URL']) {
    assert.ok(checklist.includes(name), `configuration checklist omits ${name}`)
  }
  assert.equal(manifest.files.some((file) => /before-sync|pre-legacy-cleanup|\.temp/.test(file.path)), false)
})

test('every required customer route has rate limits and a deployed Edge handler', async () => {
  const requiredRoutes = [
    'submit-service-request',
    'customer-messages',
    'upload-request-photo',
    'issue-access-token',
    'claim-customer-request',
    'customer-account',
  ]
  const edgeSource = await readFile(path.join(repoRoot, 'supabase/functions/bo-api/index.ts'), 'utf8')
  const limitsSource = await readFile(path.join(repoRoot, 'supabase/functions/bo-api/_shared/request-limits.ts'), 'utf8')
  const packagedEdgeSource = await readFile(path.join(packageRoot, 'supabase/functions/bo-api/index.ts'), 'utf8')

  for (const route of requiredRoutes) {
    assert.match(limitsSource, new RegExp(`['"]${route}['"]\\s*:`), `${route} has no route limit configuration`)
    assert.match(edgeSource, new RegExp(`action === ['"]${route}['"]`), `${route} has no Edge dispatcher`)
    assert.match(packagedEdgeSource, new RegExp(`action === ['"]${route}['"]`), `${route} is missing from packaged source`)
  }
})
