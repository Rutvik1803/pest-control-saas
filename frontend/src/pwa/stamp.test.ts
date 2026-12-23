import { describe, expect, it } from 'vitest'

import { BUILD_PLACEHOLDER, stampServiceWorker } from './stamp'

describe('stampServiceWorker', () => {
  it('writes the fingerprint in place of the placeholder', () => {
    expect(stampServiceWorker(`const BUILD = '${BUILD_PLACEHOLDER}'`, 'abcdef0123456789')).toBe("const BUILD = 'abcdef0123456789'")
  })
  it('refuses (so the build stops) when the placeholder is missing: such a worker would never update', () => {
    expect(() => stampServiceWorker("const BUILD = 'x'", 'abcdef0123456789')).toThrow(/exactly once \(found 0\)/)
  })
  it('refuses when the placeholder appears more than once', () => {
    expect(() => stampServiceWorker(`${BUILD_PLACEHOLDER} ${BUILD_PLACEHOLDER}`, 'abcdef0123456789')).toThrow(/found 2/)
  })
  it('refuses a fingerprint that is not plain hexadecimal, so nothing odd is ever written into the file', () => {
    for (const bad of ['', 'short', "abcdef01'; alert(1); '", 'ABCDEF0123456789', 'x'.repeat(16), 'a'.repeat(65)]) {
      expect(() => stampServiceWorker(BUILD_PLACEHOLDER, bad), bad).toThrow(/hexadecimal/)
    }
  })
  it('the real worker file has the placeholder exactly once', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const source = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'sw.js'), 'utf8')
    expect(() => stampServiceWorker(source, 'abcdef0123456789')).not.toThrow()
  })
})
