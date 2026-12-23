import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { applyUpdate, registerServiceWorker, resetUpdateState, updateStore, watchRegistration } from './register'

type Listener = () => void
const fakeWorker = (state = 'installing') => ({ state, postMessage: vi.fn(), addEventListener: () => undefined })
const fakeRegistration = (over: { waiting?: unknown; installing?: unknown } = {}) => {
  const listeners: Record<string, Listener> = {}
  return { waiting: null, installing: null, ...over, addEventListener: (t: string, f: Listener) => void (listeners[t] = f), update: vi.fn(async () => undefined), fire: (t: string) => listeners[t]?.() } as never as ServiceWorkerRegistration & { fire: (t: string) => void; update: ReturnType<typeof vi.fn> }
}

beforeEach(() => {
  resetUpdateState()
})

describe('noticing a new version', () => {
  it('nothing is ready at first', () => {
    expect(updateStore.getSnapshot()).toBe(false)
  })

  it('a version already waiting when the page opens, behind a running one, is ready', () => {
    const waiting = fakeWorker('installed')
    watchRegistration(fakeRegistration({ waiting }), { controller: {} as ServiceWorker })
    expect(updateStore.getSnapshot()).toBe(true)
  })

  it('the very first install is not an "update": nothing is offered when no version was running before', () => {
    const waiting = fakeWorker('installed')
    watchRegistration(fakeRegistration({ waiting }), { controller: null })
    expect(updateStore.getSnapshot()).toBe(false)
  })

  it('a version that finishes installing while another runs the page becomes ready, and listeners are told', () => {
    const installing = { state: 'installing', postMessage: vi.fn(), listeners: {} as Record<string, Listener>, addEventListener(t: string, f: Listener) { this.listeners[t] = f } }
    const registration = fakeRegistration({ installing })
    watchRegistration(registration, { controller: {} as ServiceWorker })
    const told = vi.fn()
    updateStore.subscribe(told)
    registration.fire('updatefound')
    installing.state = 'activating'
    installing.listeners['statechange']!()
    expect(updateStore.getSnapshot()).toBe(false) // not finished installing yet
    installing.state = 'installed'
    installing.listeners['statechange']!()
    expect(updateStore.getSnapshot()).toBe(true)
    expect(told).toHaveBeenCalled()
  })

  it('a first-ever install finishing (no controller yet) is not offered as an update', () => {
    const installing = { state: 'installing', postMessage: vi.fn(), listeners: {} as Record<string, Listener>, addEventListener(t: string, f: Listener) { this.listeners[t] = f } }
    const registration = fakeRegistration({ installing })
    watchRegistration(registration, { controller: null })
    registration.fire('updatefound')
    installing.state = 'installed'
    installing.listeners['statechange']!()
    expect(updateStore.getSnapshot()).toBe(false)
  })

  it('a stopped listener is not told again', () => {
    const told = vi.fn()
    const stop = updateStore.subscribe(told)
    stop()
    watchRegistration(fakeRegistration({ waiting: fakeWorker('installed') }), { controller: {} as ServiceWorker })
    expect(told).not.toHaveBeenCalled()
  })
})

describe('applying the update', () => {
  it('asks the waiting version to take over, with the exact message', () => {
    const waiting = fakeWorker('installed')
    watchRegistration(fakeRegistration({ waiting }), { controller: {} as ServiceWorker })
    applyUpdate()
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })
  it('does nothing when no version is waiting', () => {
    expect(() => applyUpdate()).not.toThrow()
  })
})

describe('registering', () => {
  let container: { register: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn>; controller: ServiceWorker | null; listeners: Record<string, Listener> }
  beforeEach(() => {
    const listeners: Record<string, Listener> = {}
    container = { register: vi.fn(async () => fakeRegistration()), addEventListener: vi.fn((t: string, f: Listener) => void (listeners[t] = f)), controller: {} as ServiceWorker, listeners }
  })
  afterEach(() => {
  vi.useRealTimers()
})
  const start = (over: Parameters<typeof registerServiceWorker>[0] = {}) => {
    let load: () => void = () => undefined
    const reload = vi.fn()
    registerServiceWorker({ enabled: true, container: container as never, reload, onLoad: (run) => void (load = run), ...over })
    return { load: () => load(), reload }
  }

  it('does nothing when it is not a real build (development), so a cached app never hides changes', () => {
    const { load } = start({ enabled: false })
    load()
    expect(container.register).not.toHaveBeenCalled()
    expect(container.addEventListener).not.toHaveBeenCalled()
  })

  it('does nothing in a browser without service workers', () => {
    expect(() => registerServiceWorker({ enabled: true, container: undefined, onLoad: (run) => run() })).not.toThrow()
  })

  it('registers the worker file at the top of the site, once the page has loaded (not before)', async () => {
    const { load } = start()
    expect(container.register).not.toHaveBeenCalled()
    load()
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
  })

  it('a browser that refuses is not an error for the app', async () => {
    container.register.mockRejectedValue(new Error('refused'))
    const { load } = start()
    load()
    await Promise.resolve()
    await Promise.resolve()
  })

  it('reloads after a takeover only if the person asked for the update', () => {
    const { reload } = start()
    container.listeners['controllerchange']!()
    expect(reload).not.toHaveBeenCalled() // a takeover nobody asked for (another tab) never reloads this screen
    const waiting = fakeWorker('installed')
    watchRegistration(fakeRegistration({ waiting }), { controller: {} as ServiceWorker })
    applyUpdate()
    container.listeners['controllerchange']!()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('looks for a new version every hour, and when the app comes back to the front', async () => {
    vi.useFakeTimers()
    const registration = fakeRegistration()
    container.register.mockResolvedValue(registration)
    const { load } = start({ everyMs: 1000 })
    load()
    await vi.advanceTimersByTimeAsync(0)
    expect(registration.update).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(registration.update).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(2)
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(2) // hidden: not asked
  })

  it('being offline when it looks for an update is normal and not an error', async () => {
    vi.useFakeTimers()
    const registration = fakeRegistration()
    registration.update.mockRejectedValue(new TypeError('Failed to fetch'))
    container.register.mockResolvedValue(registration)
    const { load } = start({ everyMs: 1000 })
    load()
    await vi.advanceTimersByTimeAsync(1500)
    expect(registration.update).toHaveBeenCalled()
  })
})
