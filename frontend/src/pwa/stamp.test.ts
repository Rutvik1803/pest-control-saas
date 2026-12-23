import { describe, expect, it } from 'vitest'

import { BUILD_PLACEHOLDER, FILES_PLACEHOLDER, stampServiceWorker } from './stamp'

const source = `const BUILD = '${BUILD_PLACEHOLDER}'\nconst FILES = JSON.parse('${FILES_PLACEHOLDER}')`
const ID = 'abcdef0123456789'

describe('stampServiceWorker', () => {
  it('writes the fingerprint and the list of built files in place of the placeholders', () => {
    expect(stampServiceWorker(source, ID, ['/assets/b-2.js', '/assets/a-1.css'])).toBe(`const BUILD = '${ID}'\nconst FILES = JSON.parse('["/assets/a-1.css","/assets/b-2.js"]')`)
  })
  it('lists each file once, in a fixed order, so the same build always gives the same worker', () => {
    expect(stampServiceWorker(source, ID, ['/assets/z.js', '/assets/a.js', '/assets/z.js'])).toContain('["/assets/a.js","/assets/z.js"]')
  })
  it('an empty list is fine (a build with nothing split)', () => {
    expect(stampServiceWorker(source, ID)).toContain("JSON.parse('[]')")
  })
  it('refuses (so the build stops) when a placeholder is missing: such a worker would never update', () => {
    expect(() => stampServiceWorker(`const FILES = JSON.parse('${FILES_PLACEHOLDER}')`, ID)).toThrow(/exactly once \(found 0\)/)
    expect(() => stampServiceWorker(`const BUILD = '${BUILD_PLACEHOLDER}'`, ID)).toThrow(/exactly once \(found 0\)/)
  })
  it('refuses when a placeholder appears more than once', () => {
    expect(() => stampServiceWorker(`${source} ${BUILD_PLACEHOLDER}`, ID)).toThrow(/found 2/)
    expect(() => stampServiceWorker(`${source} ${FILES_PLACEHOLDER}`, ID)).toThrow(/found 2/)
  })
  it('refuses a fingerprint that is not plain hexadecimal, so nothing odd is ever written into the file', () => {
    for (const bad of ['', 'short', "abcdef01'; alert(1); '", 'ABCDEF0123456789', 'x'.repeat(16), 'a'.repeat(65)]) {
      expect(() => stampServiceWorker(source, bad), bad).toThrow(/hexadecimal/)
    }
  })
  it('refuses a file name that is not a plain built script or stylesheet in /assets', () => {
    for (const bad of ["/assets/x.js'); alert(1); ('", '/assets/../secret.js', '/api/customers', '/assets/', '/assets/a b.js', 'assets/a.js', '/assets/a.html', '/assets/a.js\n', '/assets/a/b.js', 'https://evil.example/assets/a.js', '/assets/a.woff2']) {
      expect(() => stampServiceWorker(source, ID, [bad]), JSON.stringify(bad)).toThrow(/Not a plain built file name/)
    }
  })
  it('the real worker file has each placeholder exactly once', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const real = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'sw.js'), 'utf8')
    expect(() => stampServiceWorker(real, ID, ['/assets/a.js'])).not.toThrow()
  })
})
