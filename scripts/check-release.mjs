import { readFile, readdir, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const root = new URL('../', import.meta.url)
const json = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'))
const config = await json('vercel.json')
assert.equal(config.outputDirectory, 'dist')
assert.equal(config.buildCommand, 'npm run build')
for (const path of ['/', '/index.html', '/sw.js', '/manifest.webmanifest']) {
  const cache = config.headers.find(rule => rule.source === path)?.headers.find(header => header.key === 'Cache-Control')?.value
  assert.match(cache ?? '', /max-age=0.*must-revalidate/, path + ' must revalidate')
}
const features = await readFile(new URL('src/lib/features.ts', root), 'utf8')
assert.match(features, /liveAIEnabled\s*=\s*false/)
assert.match(features, /demoEnabled\s*=\s*import\.meta\.env\.DEV/)
const entry = await readFile(new URL('supabase/functions/align-ai/index.ts', root), 'utf8')
assert.match(entry, /providerKey:\s*releaseProviderKey\(/)
const shell = await readFile(new URL('dist/index.html', root), 'utf8')
assert.match(shell, /\/assets\/[^" ]+\.js/)
await stat(new URL('dist/sw.js', root))
await stat(new URL('dist/manifest.webmanifest', root))
let count = 0
async function scan(path) {
  for (const file of await readdir(new URL(path, root), { withFileTypes: true })) {
    const relative = join(path, file.name).replaceAll('\\', '/')
    if (file.isDirectory()) { await scan(relative); continue }
    if (!/\.(?:js|css|html|json|webmanifest|map)$/i.test(file.name)) continue
    const text = await readFile(new URL(relative, root), 'utf8')
    assert.doesNotMatch(text, /sb_secret_[A-Za-z0-9_-]{20,}|sk-(?:proj-|svcacct-)[A-Za-z0-9_-]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'Possible secret in ' + relative)
    // Legacy service-role JWTs must never be embedded in a public build either.
    for (const match of text.matchAll(/eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
      try { assert.notEqual(JSON.parse(Buffer.from(match[1], 'base64url').toString()).role, 'service_role', 'Privileged JWT in ' + relative) }
      catch (error) { if (error.code === 'ERR_ASSERTION') throw error }
    }
    count++
  }
}
await scan('dist')
console.log(`Release checks passed: ${count} text assets scanned; PWA cache headers, default-off live AI and development-only demo gates verified. No recognized server-secret pattern found.`)
