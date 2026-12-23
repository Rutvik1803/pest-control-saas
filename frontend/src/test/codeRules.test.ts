/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

/** Rules about the code itself. They fail the build when someone breaks a decision we made on purpose. */

const SRC = join(import.meta.dirname, '..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}
const all = files(SRC).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts'))
const isTest = (f: string) => /\.test\.(ts|tsx)$/.test(f) || f.includes(`${join(SRC, 'test')}/`)
const appCode = all.filter((f) => !isTest(f))
const tests = all.filter((f) => /\.test\.(ts|tsx)$/.test(f) && !f.endsWith('codeRules.test.ts'))
const at = (f: string) => relative(SRC, f)

/** Lines of `file` that match `pattern`, ignoring full-line comments. */
function hits(file: string, pattern: RegExp): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line) && pattern.test(line))
    .map(({ line, n }) => `${at(file)}:${n}: ${line.trim()}`)
}
const offenders = (list: string[], pattern: RegExp, allow: string[] = []) =>
  list.filter((f) => !allow.includes(at(f))).flatMap((f) => hits(f, pattern))

describe('code rules', () => {
  it('finds the files it is meant to check (so the rules below cannot pass by checking nothing)', () => {
    expect(appCode.length).toBeGreaterThan(20)
    expect(tests.length).toBeGreaterThan(8)
  })

  it('nothing is kept in browser storage: no localStorage, sessionStorage, IndexedDB or document.cookie in app code', () => {
    expect(offenders(appCode, /\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/)).toEqual([])
  })

  it('every call to the server goes through the one API client (src/api/client.ts)', () => {
    expect(offenders(appCode, /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b\s*[(.]|new (XMLHttpRequest|WebSocket|EventSource)\b/, ['api/client.ts'])).toEqual([])
  })

  it('no web address is written into the app code (only relative paths: the app talks to its own site)', () => {
    expect(offenders(appCode, /https?:\/\//, ['features/auth/redirect.ts'])).toEqual([]) // redirect.ts uses a made-up address to parse paths
  })

  it('no raw HTML, eval or dynamic code', () => {
    expect(offenders(appCode, /dangerouslySetInnerHTML|\beval\(|new Function\(|\.innerHTML\s*=|\.outerHTML\s*=|document\.write\(/)).toEqual([])
  })

  it('no console output in app code (it can leak customer details into the browser console)', () => {
    expect(offenders(appCode, /\bconsole\.(log|debug|info|warn|error)\b/)).toEqual([])
  })

  it('nothing secret is made with Math.random (passwords use the browser\'s secure random numbers)', () => {
    expect(offenders(appCode, /\bMath\.random\b/)).toEqual([])
  })

  it('the start-up file loads the zod setting before anything else (a strict Content-Security-Policy forbids the code zod would build)', () => {
    const lines = readFileSync(join(SRC, 'main.tsx'), 'utf8').split('\n').filter((l) => /^import /.test(l))
    expect(lines[0]).toBe("import './lib/zodConfig'")
  })

  it('a test hook never returns a value (Vitest would run it as cleanup: see problems-and-fixes 37 and 41)', () => {
    // `beforeEach(() => something())` returns something(); it must be `beforeEach(() => { something() })`.
    expect(offenders(tests, /\b(beforeEach|afterEach|beforeAll|afterAll)\(\s*(async\s*)?\(\)\s*=>\s*[^{\s]/)).toEqual([])
  })
})
