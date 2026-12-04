import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { workerSource } from '../scripts/pwa-worker.mjs'
import ts from 'typescript'

function worker() {
  const handlers = {}, matches = [], deleted = [], added = [], fetched = []
  const cache = { addAll: async files => added.push(...files), match: async key => { matches.push(key); return { cached: key } } }
  const self = { location: { origin: 'https://align.example' }, addEventListener: (name, fn) => { handlers[name] = fn }, clients: { claim: async () => {} }, skipWaiting: () => { self.skipped = true } }
  vm.runInNewContext(workerSource(['/index.html','/assets/app.js','/assets/app.css'], 'test'), { self, URL, caches: { open: async () => cache, keys: async () => ['align-shell-old','unrelated','align-shell-test'], delete: async key => deleted.push(key) }, fetch: async request => { fetched.push(request); return {} } })
  return { handlers, matches, deleted, added, fetched, self }
}
test('PWA never intercepts account/API/auth requests or mutations', () => {
  const w = worker()
  for (const [url, method, authorized] of [
    ['https://backend.supabase.co/rest/v1/tasks','GET',false],
    ['https://align.example/rest/v1/tasks','GET',false],
    ['https://align.example/auth/v1/token','POST',false],
    ['https://align.example/functions/v1/align-ai','POST',false],
    ['https://align.example/assets/app.js?token=private','GET',false],
    ['https://align.example/assets/app.js','GET',true],
    ['https://align.example/','POST',false],
  ]) {
    let intercepted = false
    w.handlers.fetch({ request: { url, method, mode: 'cors', headers: { has: () => authorized } }, respondWith: () => { intercepted = true } })
    assert.equal(intercepted, false, url)
  }
})
test('PWA serves only the public shell/assets offline without storing navigation tokens', async () => {
  const w = worker()
  for (const [url, mode, key] of [['https://align.example/?code=sensitive','navigate','/index.html'],['https://align.example/assets/app.js','cors','/assets/app.js']]) {
    let response
    w.handlers.fetch({ request: { url, method: 'GET', mode, headers: { has: () => false } }, respondWith: p => { response = p } })
    assert.deepEqual(await response, { cached: key })
  }
  assert.deepEqual(w.matches, ['/index.html','/assets/app.js'])
  assert.equal(w.fetched.length, 0)
})
test('PWA versions install atomically and updates wait for explicit activation', async () => {
  const w = worker(); let work
  w.handlers.install({ waitUntil: p => { work = p } }); await work
  assert.deepEqual(w.added, ['/index.html','/assets/app.js','/assets/app.css'])
  assert.equal(w.self.skipped, undefined)
  w.handlers.message({ source: {}, data: 'OTHER' }); assert.equal(w.self.skipped, undefined)
  w.handlers.message({ source: {}, data: 'ACTIVATE_UPDATE' }); assert.equal(w.self.skipped, true)
  w.handlers.activate({ waitUntil: p => { work = p } }); await work
  assert.deepEqual(w.deleted, ['align-shell-old'])
})
test('manifest has install metadata and real PNG icons including safe maskable artwork', async () => {
  const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url),'utf8'))
  assert.equal(manifest.display,'standalone'); assert.equal(manifest.scope,'/'); assert.equal(manifest.id,'/')
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'))
  for (const icon of manifest.icons) {
    const bytes = await readFile(new URL('../public'+icon.src,import.meta.url)), expected = Number(icon.sizes.split('x')[0])
    assert.equal(bytes.subarray(1,4).toString(),'PNG')
    assert.equal(bytes.readUInt32BE(16),expected); assert.equal(bytes.readUInt32BE(20),expected)
  }
})
test('first install does not announce an update; an existing controlled app does', async () => {
  const source = (await readFile(new URL('../src/lib/mobile.ts',import.meta.url),'utf8')).replace('import.meta.env.PROD','true')
  const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  for (const controlled of [false,true]) {
    let notifications = 0
    const registration = { waiting: {}, addEventListener() {} }
    const exports = {}, serviceWorker = { controller: controlled ? {} : null, register: async () => registration, addEventListener(){}, removeEventListener(){} }
    vm.runInNewContext(compiled,{exports,navigator:{serviceWorker},window:{isSecureContext:true,dispatchEvent(){}},Event})
    const cleanup = exports.registerAppWorker(()=>notifications++)
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(notifications,controlled ? 1 : 0)
    cleanup()
  }
})
