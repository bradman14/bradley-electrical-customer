import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const powerPilotRoot = path.resolve(repoRoot, '..', 'bo-power-pilot')
const manifestPath = path.join(repoRoot, 'docs', 'staging-migration-history-reconciliation.json')

export function validateManifest(manifest, exists = () => true) {
  const errors = []
  const entries = manifest.entries ?? []
  if (entries.length !== 28) errors.push(`Expected 28 captured staging rows; found ${entries.length}.`)
  const seenVersions = new Set()
  const verifiedLocal = new Map()
  for (const entry of entries) {
    if (seenVersions.has(entry.version)) errors.push(`Duplicate staging version ${entry.version}.`)
    seenVersions.add(entry.version)
    if (!entry.localCandidate || entry.mappingStatus !== 'verified') {
      errors.push(`${entry.version}/${entry.name} is not confidently mapped.`)
      continue
    }
    const root = entry.localCandidate.repository === 'Power Pilot' ? powerPilotRoot : repoRoot
    const fullPath = path.resolve(root, entry.localCandidate.file)
    if (!fullPath.startsWith(root + path.sep) || !exists(fullPath)) {
      errors.push(`${entry.version} maps to a missing or out-of-repository local migration.`)
    }
    const prior = verifiedLocal.get(fullPath)
    if (prior) errors.push(`${entry.version} and ${prior} both claim one local migration without a proven one-to-one mapping.`)
    verifiedLocal.set(fullPath, entry.version)
    if (entry.execution === 'replay' && entry.schemaStatus === 'present') {
      errors.push(`${entry.version} is scheduled for replay although its effect is verified present.`)
    }
  }
  if (seenVersions.size !== 28) errors.push(`Expected 28 distinct versions; found ${seenVersions.size}.`)

  const planned = manifest.reconciliationMigrations ?? []
  const positions = new Map(planned.map((item, index) => [`${item.repository}:${item.file}`, index]))
  const prerequisites = new Map((manifest.requiredLocalPrerequisites ?? []).map((item) => [item.id, item]))
  for (const prerequisite of prerequisites.values()) {
    if (prerequisite.status !== 'verified') {
      errors.push(`Required prerequisite is unresolved: ${prerequisite.id}.`)
    }
  }
  for (const item of planned) {
    const root = item.repository === 'Power Pilot' ? powerPilotRoot : repoRoot
    if (!exists(path.resolve(root, item.file))) errors.push(`Planned migration is missing: ${item.repository}:${item.file}.`)
    for (const dep of item.dependsOn ?? []) {
      if (!positions.has(dep) && !prerequisites.has(dep)) errors.push(`${item.repository}:${item.file} has an unlisted prerequisite ${dep}.`)
      else if (positions.has(dep) && positions.get(dep) >= positions.get(`${item.repository}:${item.file}`)) {
        errors.push(`${item.repository}:${item.file} is scheduled before prerequisite ${dep}.`)
      }
    }
  }
  return errors
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse((await readFile(manifestPath, 'utf8')).replace(/^\uFEFF/, ''))
  const errors = validateManifest(manifest, existsSync)
  if (errors.length) {
    console.error('Staging migration history is unresolved:')
    for (const error of errors) console.error(`- ${error}`)
    process.exitCode = 1
  } else {
    console.log('Staging migration history mapping passed validation.')
  }
}
