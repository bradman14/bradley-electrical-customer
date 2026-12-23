import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const [html, turnstile, supabase, app] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/TurnstileWidget.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'),
])

test('Turnstile loads synchronously and the widget waits for the API before ready/render', () => {
  assert.match(html, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit"><\/script>/)
  assert.doesNotMatch(html, /turnstile\/v0\/api\.js\?render=explicit"[^>]*(?:async|defer)/)
  assert.match(turnstile, /if \(!turnstile \|\| !container\)/)
  assert.match(turnstile, /setTimeout\(mount, 100\)/)
  assert.match(turnstile, /turnstile\.ready\(/)
  assert.match(turnstile, /turnstile\.render\(/)
  assert.match(turnstile, /catch \{[\s\S]*?setLoadError\(true\)/)
})

test('Supabase clients have separate GoTrue storage keys while customer access remains sessionless', () => {
  assert.equal((supabase.match(/createClient\(/g) ?? []).length, 2)
  assert.match(supabase, /persistSession: false/)
  assert.match(supabase, /storageKey: 'bo-customer-access-auth'/)
})

test('PWA prompt is intercepted, retained, and only invoked from the install action', () => {
  assert.match(app, /event\.preventDefault\(\)[\s\S]*?setInstallPrompt\(event as InstallPromptEvent\)/)
  assert.match(app, /if \(installPrompt\)[\s\S]*?await installPrompt\.prompt\(\)/)
  assert.match(app, /onClick=\{installApp\}/)
})
