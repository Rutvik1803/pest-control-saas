import type { Page } from '@playwright/test'

/**
 * A pretend phone for browser tests: the browser's own push features are replaced (a real subscribe would call Google's servers) by
 * ones the test controls. Shared by the fake-API tests (e2e) and the real-backend tests (e2e-real). The device keys have the shape
 * the real server insists on: a 65-byte public key and a 16-byte secret.
 */
export const KEY_BYTES = Buffer.from(Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : 7)))
/** The server's key, as the fake API hands it out. (A real server gives its own.) */
export const PUBLIC_KEY = KEY_BYTES.toString('base64url')
export const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/e2e-device-0123456789'
export const DEVICE_KEYS = { p256dh: Buffer.from([4, ...Array.from({ length: 64 }, () => 9)]).toString('base64url'), auth: Buffer.alloc(16, 5).toString('base64url') }

export type Phone = {
  hasPush?: boolean; permission?: NotificationPermission; asked?: NotificationPermission; existing?: boolean
  ios?: boolean; standalone?: boolean; readyNever?: boolean; endpoint?: string
}

export async function installPhone(page: Page, phone: Phone = {}) {
  await page.addInitScript(
    ({ cfg, keyBytes }) => {
      const win = window as unknown as Record<string, unknown>
      const keys = new Uint8Array(keyBytes).buffer
      const state = { permission: cfg.permission, asked: cfg.asked, sub: null as unknown, subscribeCalls: 0, askCalls: 0 }
      const makeSub = () => ({
        endpoint: cfg.endpoint,
        options: { applicationServerKey: keys },
        toJSON: () => ({ endpoint: cfg.endpoint, keys: { p256dh: cfg.p256dh, auth: cfg.auth } }),
        unsubscribe: async () => { state.sub = null; return true },
      })
      if (cfg.existing) state.sub = makeSub()
      const registration = {
        pushManager: {
          getSubscription: async () => state.sub,
          subscribe: async () => { state.subscribeCalls += 1; state.sub = makeSub(); return state.sub },
        },
      }
      if (cfg.hasPush) {
        Object.defineProperty(window, 'PushManager', { value: function PushManager() {}, configurable: true, writable: true })
        const FakeNotification = function Notification() {}
        // A real getter: `Object.assign` would copy the value once, and the page would never see the answer change.
        Object.defineProperty(FakeNotification, 'permission', { get: () => state.permission })
        Object.defineProperty(FakeNotification, 'requestPermission', { value: async () => { state.askCalls += 1; state.permission = state.asked; return state.asked } })
        Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: FakeNotification })
      } else {
        delete win['PushManager']
      }
      Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => (cfg.readyNever ? new Promise(() => undefined) : Promise.resolve(registration)) })
      if (cfg.ios) {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' })
        Object.defineProperty(navigator, 'standalone', { configurable: true, value: !!cfg.standalone })
      }
      win['__phone'] = state
    },
    { cfg: { hasPush: true, permission: 'default', asked: 'granted', existing: false, ios: false, standalone: false, readyNever: false, endpoint: ENDPOINT, ...phone, ...DEVICE_KEYS }, keyBytes: [...KEY_BYTES] },
  )
}

/** What the pretend phone did, for a test to check. */
export const phoneState = (page: Page) => page.evaluate(() => (window as unknown as { __phone: { sub: unknown; subscribeCalls: number; askCalls: number; permission: string } }).__phone)
