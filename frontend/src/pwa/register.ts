/**
 * Registers the service worker (public/sw.js) and tells the app when a new version of the app is ready.
 *
 * A new version waits until the person taps "Update now" (see PwaBanners): switching reloads the screen, which would lose
 * anything half typed. Only the app's own files are ever kept by the worker, never any data (see sw.js).
 */
type Listener = () => void

let ready = false
let waiting: Pick<ServiceWorker, 'postMessage'> | null = null
let applying = false
const listeners = new Set<Listener>()

function setReady(worker: Pick<ServiceWorker, 'postMessage'>) {
  waiting = worker
  ready = true
  for (const listener of listeners) listener()
}

/** For `useSyncExternalStore`: is a new version of the app waiting for the person's say-so? */
export const updateStore = {
  subscribe(listener: Listener) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  getSnapshot: () => ready,
}

/** The person agreed: the waiting version takes over, and the page reloads once it has. */
export function applyUpdate(): void {
  if (!waiting) return
  applying = true
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

/** Forgets everything (for tests). */
export function resetUpdateState(): void {
  ready = false
  waiting = null
  applying = false
  listeners.clear()
}

type Container = Pick<ServiceWorkerContainer, 'register' | 'addEventListener'> & { controller: ServiceWorker | null }
type Options = {
  enabled?: boolean
  container?: Container | undefined
  reload?: () => void
  onLoad?: (run: () => void) => void
  everyMs?: number
}

/** Watches one registration for a version that has finished installing while the old one is still running the page. */
export function watchRegistration(registration: ServiceWorkerRegistration, container: Pick<Container, 'controller'>): void {
  if (registration.waiting && container.controller) setReady(registration.waiting)
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing
    installing?.addEventListener('statechange', () => {
      // "installed" with a controller already in charge means: this is an UPDATE, not the very first install.
      if (installing.state === 'installed' && container.controller) setReady(installing)
    })
  })
}

const HOUR = 60 * 60 * 1000

export function registerServiceWorker(options: Options = {}): void {
  const enabled = options.enabled ?? import.meta.env.PROD // never in development: a cached app makes changes look like they did nothing
  const container = options.container ?? (typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : undefined)
  if (!enabled || !container) return
  const reload = options.reload ?? (() => window.location.reload())
  const onLoad = options.onLoad ?? ((run) => window.addEventListener('load', run, { once: true }))

  container.addEventListener('controllerchange', () => {
    if (applying) reload() // only after the person asked: never a surprise reload
  })
  onLoad(() => {
    void container.register('/sw.js', { scope: '/' }).then(
      (registration) => {
        watchRegistration(registration, container)
        const check = () => void registration.update().catch(() => undefined) // being offline is normal: try again later
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
        setInterval(check, options.everyMs ?? HOUR)
      },
      () => undefined, // no worker (for example a browser that refuses): the app works the same, just without offline start
    )
  })
}
