import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type PushConfig = components['schemas']['PushConfigOut']

/** What one phone hands over when it agrees to receive notifications: its push address and two keys that only that phone can use. */
export interface DeviceSubscription {
  endpoint: string
  p256dh: string
  auth: string
}

/** Can the server send notifications at all, and the (public) key a phone needs to subscribe. */
export function fetchPushConfig(): Promise<PushConfig> {
  return unwrap(client.GET('/push/config'))
}

export function saveSubscription(device: DeviceSubscription): Promise<unknown> {
  return unwrap(client.POST('/push/subscriptions', { body: { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } } }))
}

export async function forgetSubscription(endpoint: string): Promise<void> {
  await unwrap(client.POST('/push/unsubscribe', { body: { endpoint } }))
}

/** Sends a test message to the signed-in person's own devices. Resolves to how many were reached. */
export async function sendTestNotification(): Promise<number> {
  return (await unwrap(client.POST('/push/test'))).sent
}
