import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const customerRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const powerPilotRoot = path.resolve(customerRoot, '..', 'bo-power-pilot')
const manifestPath = path.join(customerRoot, 'docs', 'STAGING_FORWARD_ONLY_ALLOWLIST.json')

export async function validateForwardAllowlist(manifest, read = readFile) {
  const errors = []
  if (manifest.projectRef !== 'lmvxwdienyzdkrghoumd') errors.push('Unexpected project reference.')
  if (manifest.state !== 'HOLD') errors.push('Allowlist must remain HOLD until gates are satisfied.')
  if (manifest.historicalRows?.count !== 28 || manifest.historicalRows?.mayMarkApplied || manifest.historicalRows?.mayReplayOriginalSql) {
    errors.push('Historical rows must remain untouched and unreplayed.')
  }
  if (!Array.isArray(manifest.steps) || manifest.steps.length !== 11) errors.push('Expected exactly eleven forward-only candidates.')
  const seen = new Set()
  for (const [index, step] of (manifest.steps ?? []).entries()) {
    if (step.order !== index + 1) errors.push(`Incorrect execution order at step ${index + 1}.`)
    if (!/^[a-f0-9]{64}$/i.test(step.sha256 ?? '')) errors.push(`Invalid SQL checksum at step ${index + 1}.`)
    if (!step.preflight) errors.push(`Missing preflight at step ${index + 1}.`)
    const root = step.repository === 'Customer-App' ? customerRoot : step.repository === 'Power Pilot' ? powerPilotRoot : null
    if (!root) {
      errors.push(`Unknown repository at step ${index + 1}.`)
      continue
    }
    const filePath = path.resolve(root, step.file)
    const relative = path.relative(root, filePath)
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      errors.push(`Migration path escapes its repository at step ${index + 1}.`)
      continue
    }
    if (seen.has(filePath.toLowerCase())) errors.push(`Duplicate migration path at step ${index + 1}.`)
    seen.add(filePath.toLowerCase())
    let content
    try {
      content = await read(filePath)
    } catch {
      errors.push(`Migration file is missing at step ${index + 1}.`)
      continue
    }
    // Canonicalize CRLF -> LF only so Git core.autocrlf checkouts on Windows
    // match LF-pinned Git-blob SHA-256 digests. Any SQL, comment, or whitespace
    // modification still changes the digest and fails validation.
    const canonical = Buffer.isBuffer(content)
      ? Buffer.from(content.toString('utf8').replaceAll('\r\n', '\n'), 'utf8')
      : String(content).replaceAll('\r\n', '\n')
    const actual = createHash('sha256').update(canonical).digest('hex')
    if (actual.toLowerCase() !== step.sha256.toLowerCase()) errors.push(`SQL checksum mismatch at step ${index + 1}.`)
  }
  const excluded = new Set((manifest.excludedSupersededMigrations ?? []).map((name) => name.toLowerCase()))
  for (const step of manifest.steps ?? []) {
    const qualified = `${step.repository}:${step.file}`.toLowerCase()
    if (excluded.has(qualified)) errors.push(`Superseded migration was included: ${step.file}.`)
  }
  return errors
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse((await readFile(manifestPath, 'utf8')).replace(/^\uFEFF/, ''))
  const errors = await validateForwardAllowlist(manifest)
  if (errors.length) {
    console.error('Forward-only staging allowlist validation failed:')
    for (const error of errors) console.error(`- ${error}`)
    process.exitCode = 1
  } else {
    console.log('Forward-only allowlist integrity verified; execution state remains HOLD.')
  }
}
