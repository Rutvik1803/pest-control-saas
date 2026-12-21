import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Technician = components['schemas']['TechnicianOut']

/**
 * The business's active technicians, as a name and an id only (no phone, no pay). Owner and staff both use it, to
 * choose who does a job. The full team list, with pay, is the owner's and is a different endpoint.
 */
export function listTechnicians(signal?: AbortSignal): Promise<Technician[]> {
  return unwrap(client.GET('/technicians', { signal }))
}
