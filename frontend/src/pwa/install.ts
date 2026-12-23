import { useSyncExternalStore } from 'react'

/** The browser's "add to home screen" offer. It is not in the standard types, and it fires once, early, so it is caught at start-up. */
type InstallOffer = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

type Listener = () => void
let offer: InstallOffer | null = null
const listeners = new Set<Listener>()
const changed = () => {
  for (const listener of listeners) listener()
}

export const installStore = {
  subscribe(listener: Listener) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  getSnapshot: () => offer !== null,
}

/** Call once at start-up. */
export function listenForInstallOffer(target: Pick<Window, 'addEventListener'> = window): void {
  target.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault() // keep the offer for our own button instead of the browser's mini-bar
    offer = event as InstallOffer
    changed()
  })
  target.addEventListener('appinstalled', () => {
    offer = null
    changed()
  })
}

/** Shows the browser's own install question. Resolves true if the person said yes. */
export async function showInstallOffer(): Promise<boolean> {
  const current = offer
  if (!current) return false
  offer = null // an offer can be used once
  changed()
  await current.prompt()
  return (await current.userChoice).outcome === 'accepted'
}

export function resetInstallOffer(): void {
  offer = null
  listeners.clear()
}

export const useCanInstall = (): boolean => useSyncExternalStore(installStore.subscribe, installStore.getSnapshot, () => false)

/** Is the app already running from the home screen (so there is nothing to install)? */
export function isInstalled(env: { matchMedia?: Window['matchMedia']; standalone?: boolean } = { matchMedia: typeof window !== 'undefined' ? window.matchMedia?.bind(window) : undefined, standalone: (navigator as Navigator & { standalone?: boolean }).standalone }): boolean {
  return env.standalone === true || env.matchMedia?.('(display-mode: standalone)').matches === true
}

/** iPhones and iPads have no install button: the person has to use Share, then Add to Home Screen. */
export function isAppleMobile(userAgent: string = navigator.userAgent): boolean {
  return /iPhone|iPad|iPod/.test(userAgent)
}
