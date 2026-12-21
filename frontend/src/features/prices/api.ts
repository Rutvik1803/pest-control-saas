import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Service = components['schemas']['ServiceOut']
export type NewService = components['schemas']['ServiceIn']
export type ServicePatch = components['schemas']['ServiceUpdate']
export type PestType = Service['pest_type']

/** The price list, A to Z. Services that are switched off are hidden unless asked for. */
export function listServices(params: { includeInactive: boolean; signal?: AbortSignal }): Promise<Service[]> {
  return unwrap(client.GET('/services', { params: { query: { include_inactive: params.includeInactive } }, signal: params.signal }))
}

export function createService(body: NewService): Promise<Service> {
  return unwrap(client.POST('/services', { body }))
}

/** Send only what changed. A new rate applies to quotes made from now on; existing quotes and jobs keep theirs. */
export function updateService(id: number, patch: ServicePatch): Promise<Service> {
  return unwrap(client.PATCH('/services/{service_id}', { params: { path: { service_id: id } }, body: patch }))
}

export const PEST_TYPES: { value: PestType; label: string }[] = [
  { value: 'cockroach', label: 'Cockroach' },
  { value: 'termite', label: 'Termite' },
  { value: 'rodent', label: 'Rodent' },
  { value: 'other', label: 'Other' },
]
export const pestLabel = (pest: PestType): string => PEST_TYPES.find((p) => p.value === pest)?.label ?? pest
