import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const functionRoot = path.join(repoRoot, 'supabase', 'functions', 'bo-api')
const outputRoot = path.join(repoRoot, 'release-packages', 'staging-bo-api')
const dependency = 'npm:@supabase/supabase-js@2.119.0'

async function sha256(filePath) {
  return createHash('sha256').update(await readFile(filePath)).digest('hex')
}

async function packageStagingBoApi() {
  try {
    await readdir(outputRoot)
    throw new Error(`Refusing to overwrite existing package: ${outputRoot}`)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  const sharedNames = (await readdir(path.join(functionRoot, '_shared')))
    .filter((name) => name.endsWith('.ts'))
    .sort()
  const sourceFiles = ['index.ts', ...sharedNames.map((name) => `_shared/${name}`)]
  const indexSource = await readFile(path.join(functionRoot, 'index.ts'), 'utf8')
  if (!indexSource.includes(`'${dependency}'`) || !indexSource.includes(`'${dependency}/cors'`)) {
    throw new Error(`Edge dependency must remain pinned to ${dependency}.`)
  }

  const packageFunctionRoot = path.join(outputRoot, 'supabase', 'functions', 'bo-api')
  await mkdir(packageFunctionRoot, { recursive: true })
  const manifestFiles = []
  for (const relativePath of sourceFiles) {
    const sourcePath = path.join(functionRoot, relativePath)
    const packagePath = path.join(packageFunctionRoot, relativePath)
    await mkdir(path.dirname(packagePath), { recursive: true })
    await copyFile(sourcePath, packagePath)
    manifestFiles.push({ path: `supabase/functions/bo-api/${relativePath.replaceAll(path.sep, '/')}`, sha256: await sha256(packagePath) })
  }

  const configPath = path.join(outputRoot, 'supabase', 'config.toml')
  await writeFile(configPath, '[functions.bo-api]\nverify_jwt = false\n', 'utf8')
  manifestFiles.push({ path: 'supabase/config.toml', sha256: await sha256(configPath) })

  const manifest = {
    package: 'staging-bo-api',
    targetProjectRef: 'lmvxwdienyzdkrghoumd',
    generatedAtUtc: new Date().toISOString(),
    deploymentPerformed: false,
    runtimeDependency: dependency,
    jwtVerification: false,
    files: manifestFiles,
  }
  await writeFile(path.join(outputRoot, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  await writeFile(path.join(outputRoot, 'DEPLOYMENT.md'), `# Staging bo-api package\n\nThis package contains the current local Edge Function source and its shared TypeScript modules. It does not contain credentials or environment-variable values.\n\n## Runtime configuration\n\n- Project ref: \`${manifest.targetProjectRef}\`\n- Supabase JS dependency: \`${dependency}\`\n- JWT verification: disabled at the Supabase gateway; the function enforces signed Worker proxy requests and a temporary legacy compatibility path. Keep the signing secret configured in Supabase and Cloudflare.\n- Required project secrets: \`SUPABASE_URL\` and one supported server key (\`SUPABASE_SERVICE_ROLE_KEY\`, \`SUPABASE_SECRET_KEY\`, or \`SUPABASE_SECRET_KEYS\`). Booking/photo and Worker proxy flows also require \`TURNSTILE_SECRET\` and \`EDGE_PROXY_SIGNING_SECRET\`. No secret values are part of this package.\n\n## Deploy after approval only\n\nFrom this package root, the intended command is:\n\n\`\`\`powershell\nsupabase functions deploy bo-api --project-ref ${manifest.targetProjectRef}\n\`\`\`\n\nThis command has not been run. Before deployment, verify the required project secrets without printing values, review this manifest and the source diff, confirm Worker signing-secret parity, and obtain separate staging deployment approval.\n`, 'utf8')
  await writeFile(path.join(outputRoot, 'CONFIGURATION_CHECKLIST.md'), `# Staging configuration parity checklist

Record each check as pass/fail without copying or printing any secret value.

## Supabase Edge Function

- [ ] Target project ref is \`${manifest.targetProjectRef}\`.
- [ ] \`verify_jwt = false\` matches the package config; function-level request validation remains enabled.
- [ ] Secret names present: \`EDGE_PROXY_SIGNING_SECRET\`, \`RATE_LIMIT_HMAC_SECRET\`, \`TURNSTILE_SECRET\`, and one supported server key: \`SUPABASE_SERVICE_ROLE_KEY\`, \`SUPABASE_SECRET_KEY\`, or \`SUPABASE_SECRET_KEYS\`.
- [ ] Runtime variable \`REQUIRE_SIGNED_PROXY\` is explicitly reviewed for the compatibility/strict rollout stage.
- [ ] If set, \`TURNSTILE_HOSTNAMES\` matches the approved staging hostname list.
- [ ] \`SUPABASE_URL\` resolves to this staging project; no value is copied here.

## Cloudflare Worker and Customer-App build

- [ ] Worker staging name/account/route are positively confirmed. Current \`wrangler.jsonc\` targets production and must not be used for staging.
- [ ] Staging Worker has secrets \`SUPABASE_ANON_KEY\` and \`EDGE_PROXY_SIGNING_SECRET\`; signing secret parity with Edge is confirmed by secure metadata/check only.
- [ ] Worker vars \`SUPABASE_URL\` and \`ALLOWED_ORIGINS\` are staging-specific and contain no wildcard origin.
- [ ] Build variables set in the release environment: \`VITE_SUPABASE_URL\`, \`VITE_SUPABASE_ANON_KEY\`, \`VITE_TURNSTILE_SITEKEY\`, \`VITE_BO_API_URL\`; optional \`VITE_ANDROID_APK_URL\` is blank unless an approved signed release exists.
- [ ] No service-role, Edge secret, or signing secret is present in a \`VITE_*\` variable or browser bundle.

## Commands (separate approval required)

Edge deploy, from this package root:

\`\`\`powershell
supabase functions deploy bo-api --project-ref ${manifest.targetProjectRef}
\`\`\`

Worker deploy, only after a staging Wrangler config is supplied and target-checked:

\`\`\`powershell
npm.cmd run build
npx wrangler deploy --config wrangler.staging.jsonc
\`\`\`

The staging Wrangler config/target is not present or verified. No deploy command has been run.
`, 'utf8')

  console.log(`Prepared ${outputRoot}`)
  console.log(`Packaged ${sourceFiles.length} TypeScript source files and the bo-api gateway config.`)
  console.log('No credentials or secret values were copied; no deployment was performed.')
}

packageStagingBoApi().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Could not prepare the staging bo-api package.')
  process.exitCode = 1
})
