import { ApiError } from '@/api/client'

import type { DeviceSubscription } from './api'

/**
 * What the app needs from the phone's browser to receive notifications, written against small shapes so a test can hand in a
 * pretend browser. Nothing here keeps data: a "subscription" is the push address the browser gives this phone.
 */
export interface PushSub {
  endpoint: string
  options?: { applicationServerKey: ArrayBuffer | null }
  toJSON(): { endpoint?: string | undefined; keys?: Record<string, string> | undefined }
  unsubscribe(): Promise<boolean>
}
export interface PushRegistration {
  pushManager: {
    getSubscription(): Promise<PushSub | null>
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: BufferSource }): Promise<PushSub>
  }
}
export interface PushEnv {
  hasServiceWorker: boolean
  hasPushManager: boolean
  hasNotification: boolean
  isIos: boolean
  /** Opened from the home screen, not from a browser tab. */
  isStandalone: boolean
  permission: () => NotificationPermission
  requestPermission: () => Promise<NotificationPermission>
  registration: () => Promise<PushRegistration>
}

/** How long to wait for the app's service worker before saying it is not ready (it never answers if none is registered). */
export const READY_TIMEOUT_MS = 10_000

export function browserEnv(): PushEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator
  const win = typeof window === 'undefined' ? undefined : window
  const userAgent = nav?.userAgent ?? ''
  // An iPad can say it is a Mac, so a Mac that has a touch screen is an iPad.
  const isIos = /iPhone|iPad|iPod/.test(userAgent) || (nav?.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)
  const isStandalone = (nav as { standalone?: boolean } | undefined)?.standalone === true || win?.matchMedia?.('(display-mode: standalone)').matches === true
  return {
    hasServiceWorker: !!nav && 'serviceWorker' in nav,
    hasPushManager: !!win && 'PushManager' in win,
    hasNotification: !!win && 'Notification' in win,
    isIos,
    isStandalone,
    permission: () => Notification.permission,
    requestPermission: () => Notification.requestPermission(),
    registration: () =>
      Promise.race([
        navigator.serviceWorker.ready as Promise<PushRegistration>,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The app is not ready for notifications yet.')), READY_TIMEOUT_MS)),
      ]),
  }
}

/**
 * ok: this phone can take notifications.
 * install-first: an iPhone only allows them for an app opened from the home screen.
 * update-ios: opened from the home screen, but the iPhone is too old (iOS 16.4 or newer is needed).
 * unsupported: this browser cannot.
 */
export type Availability = 'ok' | 'install-first' | 'update-ios' | 'unsupported'

export function availability(env: PushEnv): Availability {
  if (env.hasServiceWorker && env.hasPushManager && env.hasNotification) return 'ok'
  if (env.isIos) return env.isStandalone ? 'update-ios' : 'install-first'
  return 'unsupported'
}

/** The browser wants the server's public key as bytes. It arrives as URL-safe base64 text. */
export function urlBase64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const padded = (text + '='.repeat((4 - (text.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function sameBytes(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false
  const left = new Uint8Array(a)
  return left.every((value, index) => value === b[index])
}

export function deviceOf(sub: PushSub): DeviceSubscription {
  const { endpoint, keys } = sub.toJSON()
  if (!endpoint || !keys?.['p256dh'] || !keys['auth']) throw new Error('The phone did not give a complete push address.')
  return { endpoint, p256dh: keys['p256dh'], auth: keys['auth'] }
}

/** Is this phone subscribed in the browser? Any problem answers "no". */
export async function isSubscribed(env: PushEnv): Promise<boolean> {
  if (availability(env) !== 'ok') return false
  try {
    return (await (await env.registration()).pushManager.getSubscription()) !== null
  } catch {
    return false
  }
}

export type TurnOnResult = { ok: true } | { ok: false; reason: 'unsupported' | 'blocked' | 'failed' }

/**
 * Asks permission (this must run straight from a tap: an iPhone ignores the question otherwise), subscribes this phone, and hands the
 * result to `save`, which tells the server. The permission question is the very first thing awaited, on purpose.
 */
export async function turnOn(env: PushEnv, publicKey: string, save: (device: DeviceSubscription) => Promise<unknown>): Promise<TurnOnResult> {
  if (availability(env) !== 'ok') return { ok: false, reason: 'unsupported' }
  const permission = env.permission() === 'granted' ? 'granted' : await env.requestPermission()
  if (permission !== 'granted') return { ok: false, reason: 'blocked' }
  try {
    const registration = await env.registration()
    const key = urlBase64ToBytes(publicKey)
    let sub = await registration.pushManager.getSubscription()
    // A subscription made for another server key (the keys were changed) cannot be reused: start again with the current one.
    if (sub && !sameBytes(sub.options?.applicationServerKey, key)) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    try {
      await save(deviceOf(sub))
    } catch (error) {
      await sub.unsubscribe().catch(() => false) // the server did not take it: do not leave the phone half on
      throw error
    }
    return { ok: true }
  } catch (error) {
    if (error instanceof ApiError) throw error // the server's own words (not set up, not allowed...) are shown as they are
    return { ok: false, reason: 'failed' }
  }
}

/**
 * Turns this phone off. The server is told first, while the address is still known; if that fails the phone is left on, so what the
 * screen says stays true (`strict`). When signing out, a failure is ignored: the phone is switched off in the browser either way.
 */
export async function turnOff(env: PushEnv, forget: (endpoint: string) => Promise<unknown>, strict: boolean): Promise<void> {
  if (availability(env) !== 'ok') return
  const sub = await (await env.registration()).pushManager.getSubscription()
  if (!sub) return
  try {
    await forget(sub.endpoint)
  } catch (error) {
    if (strict) throw error
  }
  await sub.unsubscribe()
}
