import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, relative, sep } from 'node:path'
import { workerSource } from './pwa-worker.mjs'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  return (await Promise.all(entries.map(e => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))).flat()
}
// Only public application files enter this cache. Never cache a runtime response.
const paths = (await files(root)).filter(p => /(?:index\.html|manifest\.webmanifest|icons[/\\].+\.(?:png|svg)|assets[/\\].+\.(?:js|css))$/.test(p)).sort()
const hash = createHash('sha256')
for (const path of paths) { hash.update(relative(root, path)); hash.update(await readFile(path)) }
const urls = paths.map(p => '/' + relative(root, p).split(sep).join('/'))
await writeFile(join(root, 'sw.js'), workerSource(urls, hash.digest('hex').slice(0, 16)))
console.log(`PWA: versioned application shell and ${urls.length} public files; no account/API caching.`)
