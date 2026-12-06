import { build } from 'vite'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

for (const name of ['align-ai', 'align-account']) {
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { target: 'es2022', minify: false, write: false,
      lib: { entry: fileURLToPath(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url)), formats: ['es'], fileName: () => 'index.js' } },
  })
  const outputs = Array.isArray(result) ? result : [result]
  const chunks = outputs.flatMap(output => 'output' in output ? output.output : []).filter(output => output.type === 'chunk')
  if (chunks.length !== 1 || chunks[0].imports.length || chunks[0].dynamicImports.length)
    throw new Error(`${name}: dashboard bundle must contain one complete file without unresolved imports`)
  const code = `// Server-only dashboard bundle generated from Align repository sources.\n// Credentials are read only from Supabase secrets, never embedded.\n${chunks[0].code}`
  if (!code.includes('/auth/v1/user') || (name === 'align-ai' && !code.includes('releaseProviderKey')))
    throw new Error(`${name}: authentication/release guard missing`)
  await writeFile(new URL(`../${name}-dashboard.local`, import.meta.url), code)
  console.log(`Prepared ${name}-dashboard.local (${code.length} characters). Server-only; do not place in public or dist.`)
}
