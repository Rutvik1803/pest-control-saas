// Fails if src/api/schema.d.ts is out of date with ../docs/openapi.json.
// Run by `npm run api:check` (and in CI later). Fix with `npm run api:types`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'api-types-'))
const fresh = join(dir, 'schema.d.ts')
try {
  execFileSync('npx', ['openapi-typescript', '../docs/openapi.json', '-o', fresh], { stdio: 'ignore' })
  const same = readFileSync(fresh, 'utf8') === readFileSync('src/api/schema.d.ts', 'utf8')
  if (!same) {
    console.error('src/api/schema.d.ts is out of date. Run: npm run api:types')
    process.exit(1)
  }
  console.log('API types are up to date.')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
