import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Overview = components['schemas']['OverviewOut']

/** Today at a glance. Owner and staff only; what is owed to technicians comes back only for the owner. */
export function fetchOverview(): Promise<Overview> {
  return unwrap(client.GET('/overview'))
}
