import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'
import { parseId } from '@/lib/ids'

export type Job = components['schemas']['JobOut']
export type NewJob = components['schemas']['NewJobIn']

export const parseJobId = parseId

/** Makes a job from a quote. With a technician AND a date it is scheduled; otherwise it stays a quote. */
export function createJob(body: NewJob): Promise<Job> {
  return unwrap(client.POST('/jobs', { body }))
}

export function getJob(id: number, signal?: AbortSignal): Promise<Job> {
  return unwrap(client.GET('/jobs/{job_id}', { params: { path: { job_id: id } }, signal }))
}
