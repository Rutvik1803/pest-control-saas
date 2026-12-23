/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

import { describe, expect, it, vi } from 'vitest'

import { stampServiceWorker } from './stamp'

/**
 * These tests RUN public/sw.js, the file the browser runs, against a pretend browser (a cache, a network, the events), and
 * check what it does with each kind of request. The most important thing checked: nothing from /api is ever kept or answered.
 */
const ORIGIN = 'https://app.test'
const INDEX = '<!doctype html><script type="module" src="/assets/index-aaa111.js"></script><link rel="stylesheet" href="/assets/index-bbb222.css"><link rel="modulepreload" href="/assets/index-aaa111.js?x=1">'
const SOURCE = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'sw.js'), 'utf8')
const key = (x: string | Request) => new URL(typeof x === 'string' ? x : x.url, ORIGIN).pathname

type Fetches = Record<string, () => Response | Promise<Response>>

function setup(version = 'a'.repeat(16), network: Fetches = {}, existingCaches: Record<string, string[]> = {}, files: string[] = []) {
  const handlers: Record<string, (event: unknown) => void> = {}
  const stores = new Map<string, Map<string, Response>>()
  for (const [name, paths] of Object.entries(existingCaches)) stores.set(name, new Map(paths.map((p) => [p, new Response('old')])))
  const fetched: { url: string; init?: RequestInit | undefined }[] = []
  const cacheStorage = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)!
      return {
        // Like the real cache: a saved answer that says "Vary: Origin" only matches a request with the same Origin header (none here),
        // unless the lookup says to ignore Vary.
        match: async (r: string | Request, options?: { ignoreVary?: boolean }) => {
          const saved = store.get(key(r))
          if (!saved) return undefined
          const askedWithOrigin = typeof r !== 'string' && r.headers.get('origin') !== null
          if (saved.headers.get('vary') === 'Origin' && askedWithOrigin && !options?.ignoreVary) return undefined
          return saved.clone()
        },
        put: async (r: string | Request, response: Response) => void store.set(key(r), response),
        keys: async () => [...store.keys()],
      }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  const self = { addEventListener: (type: string, fn: (event: unknown) => void) => void (handlers[type] = fn), location: { origin: ORIGIN }, skipWaiting: vi.fn(), clients: { claim: vi.fn(async () => undefined) } }
  const fakeFetch = async (r: string | Request, init?: RequestInit) => {
    const url = typeof r === 'string' ? r : r.url
    fetched.push({ url: key(url), init })
    const answer = network[key(url)]
    if (!answer) throw new TypeError('Failed to fetch') // no signal
    return answer()
  }
  vm.runInNewContext(stampServiceWorker(SOURCE, version, files), { self, caches: cacheStorage, fetch: fakeFetch, URL, Response, Set, Promise, Error, TypeError })
  const everyKey = () => [...stores.entries()].flatMap(([name, s]) => [...s.keys()].map((k) => `${name}${k}`))
  return {
    self, stores, fetched, everyKey,
    install: async () => {
      const waits: Promise<unknown>[] = []
      handlers['install']!({ waitUntil: (p: Promise<unknown>) => waits.push(p) })
      await Promise.all(waits)
    },
    activate: async () => {
      const waits: Promise<unknown>[] = []
      handlers['activate']!({ waitUntil: (p: Promise<unknown>) => waits.push(p) })
      await Promise.all(waits)
    },
    message: (data: unknown) => handlers['message']!({ data }),
    /** Sends a request through the worker. `answer` is undefined when the worker left it to the browser. */
    request: async (path: string, init: { method?: string; mode?: string; origin?: string; headers?: Record<string, string> } = {}) => {
      let answer: Promise<Response> | undefined
      const request = new Request(`${init.origin ?? ORIGIN}${path}`, { method: init.method ?? 'GET', ...(init.headers ? { headers: init.headers } : {}) })
      Object.defineProperty(request, 'mode', { value: init.mode ?? 'cors' })
      handlers['fetch']!({ request, respondWith: (p: Promise<Response>) => (answer = p) })
      return answer ? await answer : undefined
    },
  }
}
const OK = (body = 'x') => () => new Response(body, { status: 200, headers: { Vary: 'Origin' } }) // as a real server answers
const online = { '/index.html': OK(INDEX), '/assets/index-aaa111.js': OK('js'), '/assets/index-bbb222.css': OK('css') }

describe('installing a version', () => {
  it('keeps the page that starts the app and the built files it names, once each, and nothing else', async () => {
    const sw = setup('b'.repeat(16), online)
    await sw.install()
    expect(sw.everyKey().sort()).toEqual([`app-${'b'.repeat(16)}/assets/index-aaa111.js`, `app-${'b'.repeat(16)}/assets/index-bbb222.css`, `app-${'b'.repeat(16)}/index.html`])
  })
  it('asks the network for the page afresh, never from a browser cache', async () => {
    const sw = setup('b'.repeat(16), online)
    await sw.install()
    expect(sw.fetched[0]).toEqual({ url: '/index.html', init: { cache: 'no-store' } })
  })
  it('also saves the pieces of the app that are not named in the start page (screens that load when first opened), so they open offline', async () => {
    const lazy = ['/assets/TeamPage-ccc333.js', '/assets/vendor-ddd444.js', '/assets/TeamPage-eee555.css']
    const network = { ...online, '/assets/TeamPage-ccc333.js': OK('team'), '/assets/vendor-ddd444.js': OK('vendor'), '/assets/TeamPage-eee555.css': OK('teamcss') }
    const sw = setup('b'.repeat(16), network, {}, lazy)
    await sw.install()
    expect(sw.everyKey().map((k) => k.slice(k.indexOf('/'))).sort()).toEqual(['/assets/TeamPage-ccc333.js', '/assets/TeamPage-eee555.css', '/assets/index-aaa111.js', '/assets/index-bbb222.css', '/assets/vendor-ddd444.js', '/index.html'])
    // Nothing is fetched twice when a piece is both in the start page and in the list.
    const again = setup('b'.repeat(16), online, {}, ['/assets/index-aaa111.js'])
    await again.install()
    expect(again.fetched.filter((f) => f.url === '/assets/index-aaa111.js')).toHaveLength(1)
  })
  it('a piece in the list that cannot be fetched fails the install, so a half-saved version never takes over', async () => {
    const sw = setup('b'.repeat(16), { ...online, '/assets/missing-fff666.js': () => new Response('gone', { status: 404 }) }, {}, ['/assets/missing-fff666.js'])
    await expect(sw.install()).rejects.toThrow(/could not be fetched/)
    const noSignal = setup('b'.repeat(16), online, {}, ['/assets/missing-fff666.js']) // or the request itself fails
    await expect(noSignal.install()).rejects.toThrow()
  })
  it('fails as a whole when one file cannot be fetched, so the old version stays in charge', async () => {
    const sw = setup('b'.repeat(16), { ...online, '/assets/index-bbb222.css': () => new Response('gone', { status: 404 }) })
    await expect(sw.install()).rejects.toThrow(/could not be fetched/)
  })
  it('fails when the page itself cannot be fetched', async () => {
    const sw = setup('b'.repeat(16), { '/index.html': () => new Response('down', { status: 503 }) })
    await expect(sw.install()).rejects.toThrow()
  })
  it('does not take over by itself: the new version waits for the person', async () => {
    const sw = setup('b'.repeat(16), online)
    await sw.install()
    expect(sw.self.skipWaiting).not.toHaveBeenCalled()
  })
})

describe('taking over', () => {
  it('takes over only when the app says so, with the exact message', () => {
    const sw = setup()
    for (const other of [undefined, null, 'SKIP_WAITING', { type: 'skip_waiting' }, { type: 'SKIP_WAITING ' }, { type: 'DELETE_EVERYTHING' }, 42, {}]) sw.message(other)
    expect(sw.self.skipWaiting).not.toHaveBeenCalled()
    sw.message({ type: 'SKIP_WAITING' })
    expect(sw.self.skipWaiting).toHaveBeenCalledTimes(1)
  })
  it('on activation removes the files of older versions, keeps its own, and claims the open pages', async () => {
    const mine = `app-${'c'.repeat(16)}`
    const sw = setup('c'.repeat(16), online, { [mine]: ['/index.html'], [`app-${'a'.repeat(16)}`]: ['/index.html'], [`app-${'b'.repeat(16)}`]: ['/assets/x.js'] })
    await sw.activate()
    expect([...sw.stores.keys()]).toEqual([mine])
    expect(sw.self.clients.claim).toHaveBeenCalledTimes(1)
  })
  it('leaves caches that are not its own alone', async () => {
    const sw = setup('c'.repeat(16), online, { 'something-else': ['/x'] })
    await sw.activate()
    expect([...sw.stores.keys()]).toContain('something-else')
  })
})

describe('what it leaves to the browser (never answered, never kept)', () => {
  const left = async (path: string, init?: Parameters<ReturnType<typeof setup>['request']>[1]) => {
    const sw = setup('d'.repeat(16), online)
    await sw.install()
    return { answer: await sw.request(path, init), sw }
  }
  it.each([
    ['/api/customers'], ['/api/auth/me'], ['/api/invoices/12/bill'], ['/api/jobs/3/report'], ['/api/customers/7/export'], ['/api'], ['/api/'],
  ])('data: %s, even when it is a page opened in a new tab (a bill, a report)', async (path) => {
    expect((await left(path)).answer).toBeUndefined()
    expect((await left(path, { mode: 'navigate' })).answer).toBeUndefined()
  })
  it('anything that is not a plain read: saves, deletes, uploads', async () => {
    // Whatever it is aimed at, and however it is sent (a form submission is a page "navigation"), a save is never the worker's business.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const path of ['/index.html', '/assets/index-aaa111.js', '/customers/1']) {
        for (const mode of ['cors', 'navigate']) expect((await left(path, { method, mode })).answer, `${method} ${path} ${mode}`).toBeUndefined()
      }
    }
  })
  it('anything from another site', async () => {
    expect((await left('/assets/index-aaa111.js', { origin: 'https://other.example' })).answer).toBeUndefined()
  })
  it('files that are not the app\'s built files and not a page (icons, the manifest, the worker itself)', async () => {
    for (const path of ['/icons/icon-192.png', '/favicon.svg', '/manifest.webmanifest', '/sw.js']) expect((await left(path)).answer, path).toBeUndefined()
  })
})

describe('opening the app', () => {
  it('any address of the app opens the saved page, with no network at all', async () => {
    const sw = setup('e'.repeat(16), online)
    await sw.install()
    const before = sw.fetched.length
    for (const path of ['/', '/customers/12', '/more/team/3?x=1', '/money/bills/9']) {
      const answer = await sw.request(path, { mode: 'navigate' })
      expect(await answer!.text(), path).toBe(INDEX)
    }
    expect(sw.fetched.length).toBe(before) // nothing was asked of the network
  })
  it('with nothing saved yet and no signal: a plain page that says so, not a browser error', async () => {
    const sw = setup('e'.repeat(16), {})
    const answer = (await sw.request('/', { mode: 'navigate' }))!
    expect(answer.status).toBe(503)
    expect(await answer.text()).toContain('You are offline')
  })
  it('with nothing saved yet but a signal: the page from the network', async () => {
    const sw = setup('e'.repeat(16), online)
    const answer = (await sw.request('/', { mode: 'navigate' }))!
    expect(await answer.text()).toBe(INDEX)
  })
})

describe('the built files', () => {
  it('a saved file is answered without the network', async () => {
    const sw = setup('f'.repeat(16), online)
    await sw.install()
    const before = sw.fetched.length
    expect(await (await sw.request('/assets/index-aaa111.js'))!.text()).toBe('js')
    expect(sw.fetched.length).toBe(before)
  })
  it('also when the page asks the way a script tag does (with an Origin header) and the server says "Vary: Origin"', async () => {
    const sw = setup('f'.repeat(16), online)
    await sw.install()
    const before = sw.fetched.length
    expect(await (await sw.request('/assets/index-aaa111.js', { headers: { Origin: ORIGIN } }))!.text()).toBe('js')
    expect(sw.fetched.length).toBe(before) // from the phone, not the network: this is what failed on a real browser, offline
  })
  it('and the same for the page that starts the app', async () => {
    const sw = setup('f'.repeat(16), online)
    await sw.install()
    const answer = await sw.request('/customers/1', { mode: 'navigate', headers: { Origin: ORIGIN } })
    expect(await answer!.text()).toBe(INDEX)
  })
  it('a file not saved yet (a font, named inside the stylesheet) is fetched once, saved, and then answered from the phone', async () => {
    const sw = setup('f'.repeat(16), { ...online, '/assets/inter-latin-111.woff2': OK('font') })
    await sw.install()
    expect(await (await sw.request('/assets/inter-latin-111.woff2'))!.text()).toBe('font')
    const afterFirst = sw.fetched.length
    expect(await (await sw.request('/assets/inter-latin-111.woff2'))!.text()).toBe('font')
    expect(sw.fetched.length).toBe(afterFirst)
    expect(sw.everyKey()).toContain(`app-${'f'.repeat(16)}/assets/inter-latin-111.woff2`)
  })
  it('a failed answer (not found, server trouble) is passed on and never saved', async () => {
    const sw = setup('f'.repeat(16), { ...online, '/assets/missing.js': () => new Response('no', { status: 404 }) })
    await sw.install()
    const answer = (await sw.request('/assets/missing.js'))!
    expect(answer.status).toBe(404)
    expect(sw.everyKey().some((k) => k.endsWith('/assets/missing.js'))).toBe(false)
  })
})

describe('the promise about data', () => {
  it('after every kind of request, the only things on the phone are the page and built files', async () => {
    const sw = setup('9'.repeat(16), { ...online, '/api/customers': OK('[{"name":"Mehul Shah"}]'), '/assets/inter-111.woff2': OK('font'), '/icons/icon-192.png': OK('png') })
    await sw.install()
    await sw.activate()
    for (const [path, init] of [
      ['/api/customers', {}], ['/api/customers', { mode: 'navigate' }], ['/api/invoices/1/bill', { mode: 'navigate' }], ['/customers/1', { mode: 'navigate' }],
      ['/assets/inter-111.woff2', {}], ['/icons/icon-192.png', {}], ['/api/customers', { method: 'POST' }],
    ] as const) await sw.request(path, init)
    for (const stored of sw.everyKey()) expect(stored, stored).toMatch(/^app-[a-f0-9]{16}\/(index\.html|assets\/[^/]+)$/)
    for (const response of sw.stores.values()) for (const value of response.values()) expect(await value.clone().text()).not.toContain('Mehul Shah')
  })
})
