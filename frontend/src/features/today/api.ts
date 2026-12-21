import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type MyJob = components['schemas']['MyJob']

/**
 * The signed-in technician's own visits for today, as the BUSINESS counts "today" (the server decides, not the phone).
 * The answer has no prices and no pay: the server never sends them to a technician.
 */
export function listMyJobs(signal?: AbortSignal): Promise<MyJob[]> {
  return unwrap(client.GET('/my/jobs', { signal }))
}
