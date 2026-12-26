/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

import { describe, expect, it, vi } from 'vitest'

import { stampServiceWorker } from './stamp'

/**
 * These tests RUN public/sw.js (the file the browser runs) and send it push messages and taps, checking what it shows and where a
 * tap goes. The two things that matter most: a notification is ALWAYS shown (a phone that gets pushes with nothing shown loses the
 * permission), and a tap can only ever open an address inside this app.
 */
const ORIGIN = 'https://app.test'
const SOURCE = readFileSync(join(import.meta.dirname, '..', '..', 'public', 'sw.js'), 'utf8')

type Options = { body: string; icon: string; badge: string; tag: string; renotify: boolean; data: { url: string } }
type Handler = (event: unknown) => void

interface FakeWindow {
  url: string
  focus: ReturnType<typeof vi.fn>
  navigate?: ReturnType<typeof vi.fn>
}

function setup(windows: FakeWindow[] = []) {
  const handlers: Record<string, Handler> = {}
  const shown: { title: string; options: Options }[] = []
  const opened: string[] = []
  const self = {
    addEventListener: (type: string, fn: Handler) => void (handlers[type] = fn),
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(),
    registration: { showNotification: async (title: string, options: Options) => void shown.push({ title, options }) },
    clients: { matchAll: async () => windows, openWindow: async (url: string) => void opened.push(url), claim: async () => undefined },
  }
  // No `fetch` and no `caches` here on purpose: if a push or a tap tried to reach the network or keep anything, it would throw.
  vm.runInNewContext(stampServiceWorker(SOURCE, 'a'.repeat(16), []), { self, URL, Response, Set, Promise, Error, TypeError, JSON })
  return {
    shown, opened,
    push: async (message: unknown | (() => never)) => {
      const waits: Promise<unknown>[] = []
      const data = message === undefined ? null : { json: () => (typeof message === 'function' ? (message as () => never)() : message) }
      handlers['push']!({ data, waitUntil: (p: Promise<unknown>) => waits.push(p) })
      await Promise.all(waits)
    },
    tap: async (data: unknown) => {
      const waits: Promise<unknown>[] = []
      const closed = vi.fn()
      handlers['notificationclick']!({ notification: { close: closed, data }, waitUntil: (p: Promise<unknown>) => waits.push(p) })
      await Promise.all(waits)
      return closed
    },
  }
}

describe('a push message', () => {
  it('is shown as a notification with the words it came with, the app icon, and the address to open', async () => {
    const sw = setup()
    await sw.push({ kind: 'job_assigned', title: 'New job assigned', body: 'Open the app to see your visits.', url: '/today' })
    expect(sw.shown).toEqual([
      { title: 'New job assigned', options: { body: 'Open the app to see your visits.', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'job_assigned', renotify: true, data: { url: '/today' } } },
    ])
  })

  it.each([
    ['no data at all', undefined],
    ['text that is not JSON', () => { throw new SyntaxError('Unexpected token') }],
    ['null', null],
    ['a bare string', 'hello'],
    ['a number', 42],
    ['an empty object', {}],
    ['an array', ['a']],
    ['a title that is not text', { title: { evil: true }, body: 7 }],
  ])('still shows a notification, named after the app, when it is %s', async (_label, message) => {
    const sw = setup()
    await sw.push(message as never)
    expect(sw.shown).toHaveLength(1) // a phone that receives pushes and shows nothing loses the permission
    expect(sw.shown[0]!.title).toBe('Pest Control')
    expect(sw.shown[0]!.options.body).toBe('')
    expect(sw.shown[0]!.options.data.url).toBe('/')
  })

  it('cuts long words, and shows markup as plain text instead of acting on it', async () => {
    const sw = setup()
    await sw.push({ title: 'T'.repeat(500), body: 'B'.repeat(500), kind: 'k'.repeat(200) })
    expect(sw.shown[0]!.title).toHaveLength(80)
    expect(sw.shown[0]!.options.body).toHaveLength(160)
    expect(sw.shown[0]!.options.tag).toHaveLength(40)
    const other = setup()
    await other.push({ title: '<img src=x onerror=alert(1)>', body: '<script>alert(1)</script>' })
    expect(other.shown[0]!.title).toBe('<img src=x onerror=alert(1)>') // handed to the phone as text; the system shows it as text
  })

  it('never touches the network or keeps anything (the worker has no way to: it was given neither)', async () => {
    const sw = setup()
    await expect(sw.push({ title: 'x', url: '/today' })).resolves.toBeUndefined()
    await expect(sw.tap({ url: '/today' })).resolves.toBeDefined()
  })

  it.each([
    ['/today', '/today'], ['/jobs/12', '/jobs/12'], ['/money/bills/3?x=1', '/money/bills/3?x=1'],
    ['//evil.example', '/'], ['///evil.example', '/'], ['/\\evil.example', '/'], ['https://evil.example/', '/'], ['http://evil.example', '/'],
    ['javascript:alert(1)', '/'], ['data:text/html,<b>x</b>', '/'], ['today', '/'], ['', '/'], [null, '/'], [42, '/'], [{ a: 1 }, '/'],
    ['/ok\nbad', '/'], ['/ok\u0000bad', '/'], ['/' + 'a'.repeat(300), '/'],
  ])('can only name an address inside the app: %j becomes %j', async (url, expected) => {
    const sw = setup()
    await sw.push({ title: 'x', url })
    expect(sw.shown[0]!.options.data.url).toBe(expected)
  })
})

describe('tapping a notification', () => {
  it('closes it and opens the address in a new window when the app is not open', async () => {
    const sw = setup([])
    const closed = await sw.tap({ url: '/today' })
    expect(closed).toHaveBeenCalledOnce()
    expect(sw.opened).toEqual(['/today'])
  })

  it('brings the app that is already open to the front and sends it to the address', async () => {
    const open: FakeWindow = { url: `${ORIGIN}/more`, focus: vi.fn(async () => undefined), navigate: vi.fn(async () => undefined) }
    const sw = setup([open])
    await sw.tap({ url: '/today' })
    expect(open.focus).toHaveBeenCalledOnce()
    expect(open.navigate).toHaveBeenCalledWith('/today')
    expect(sw.opened).toEqual([]) // no second copy of the app
  })

  it('opens a new window when the open one cannot be reused (a browser without navigate, or one that refuses)', async () => {
    const noNavigate: FakeWindow = { url: `${ORIGIN}/`, focus: vi.fn(async () => undefined) }
    const first = setup([noNavigate])
    await first.tap({ url: '/today' })
    expect(noNavigate.focus).toHaveBeenCalled()
    expect(first.opened).toEqual([]) // focusing was enough where navigate is missing: the app opens at its own screen

    const refuses: FakeWindow = { url: `${ORIGIN}/`, focus: vi.fn(async () => { throw new Error('not allowed') }) }
    const second = setup([refuses])
    await second.tap({ url: '/today' })
    expect(second.opened).toEqual(['/today'])
  })

  it('ignores windows that belong to another site', async () => {
    const stranger: FakeWindow = { url: 'https://evil.example/', focus: vi.fn(async () => undefined), navigate: vi.fn(async () => undefined) }
    const sw = setup([stranger])
    await sw.tap({ url: '/today' })
    expect(stranger.focus).not.toHaveBeenCalled()
    expect(stranger.navigate).not.toHaveBeenCalled()
    expect(sw.opened).toEqual(['/today'])
  })

  it.each([['//evil.example'], ['https://evil.example'], ['javascript:alert(1)'], [undefined], [null], [7]])('an unsafe address %j in the notification opens the app, not that address', async (url) => {
    const sw = setup([])
    await sw.tap(url === undefined ? undefined : { url })
    expect(sw.opened).toEqual(['/'])
  })
})
