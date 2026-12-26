import { vi } from 'vitest'

import type { PushEnv, PushRegistration, PushSub } from '@/features/notifications/browserPush'

/** A pretend phone for tests: which abilities it has, what the permission is, and what it does when asked. */

export const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : (i * 7) % 256))
export const PUBLIC_KEY = btoa(String.fromCharCode(...KEY_BYTES)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function fakeSub(endpoint = 'https://fcm.googleapis.com/fcm/send/abc', key: Uint8Array | null = KEY_BYTES): PushSub & { unsubscribe: ReturnType<typeof vi.fn> } {
  return {
    endpoint,
    options: { applicationServerKey: key ? (key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength) as ArrayBuffer) : null },
    toJSON: () => ({ endpoint, keys: { p256dh: 'BP256dhKeyForTestsOnly0123456789', auth: 'AuthSecret0123456' } }),
    unsubscribe: vi.fn(async () => true),
  }
}

export interface FakePhone {
  env: PushEnv
  order: string[]
  subscribe: ReturnType<typeof vi.fn>
  getSubscription: ReturnType<typeof vi.fn>
  requestPermission: ReturnType<typeof vi.fn>
  setPermission: (value: NotificationPermission) => void
}

export function fakePhone(options: {
  hasServiceWorker?: boolean
  hasPushManager?: boolean
  hasNotification?: boolean
  isIos?: boolean
  isStandalone?: boolean
  permission?: NotificationPermission
  asked?: NotificationPermission // what the person answers when asked
  existing?: PushSub | null
  readyFails?: boolean
} = {}): FakePhone {
  let permission = options.permission ?? 'default'
  const order: string[] = []
  const created = fakeSub()
  const getSubscription = vi.fn(async () => {
    order.push('getSubscription')
    return options.existing ?? null
  })
  const subscribe = vi.fn(async () => {
    order.push('subscribe')
    return created
  })
  const requestPermission = vi.fn(async () => {
    order.push('requestPermission')
    permission = options.asked ?? 'granted'
    return permission
  })
  const registration: PushRegistration = { pushManager: { getSubscription, subscribe } }
  const env: PushEnv = {
    hasServiceWorker: options.hasServiceWorker ?? true,
    hasPushManager: options.hasPushManager ?? true,
    hasNotification: options.hasNotification ?? true,
    isIos: options.isIos ?? false,
    isStandalone: options.isStandalone ?? false,
    permission: () => permission,
    requestPermission,
    registration: async () => {
      order.push('registration')
      if (options.readyFails) throw new Error('The app is not ready for notifications yet.')
      return registration
    },
  }
  return { env, order, subscribe, getSubscription, requestPermission, setPermission: (value) => void (permission = value) }
}
