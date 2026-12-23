import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Business = components['schemas']['BusinessOut']
export type BusinessPatch = components['schemas']['BusinessUpdate']

/** The business's own details, as printed on bills and service reports. Owner and staff can read them. */
export function getBusiness(signal?: AbortSignal): Promise<Business> {
  return unwrap(client.GET('/business', { signal }))
}

/** Send only what changed. `null` clears phone, address, UPI id or warranty terms (never the name). */
export function updateBusiness(patch: BusinessPatch): Promise<Business> {
  return unwrap(client.PATCH('/business', { body: patch }))
}
