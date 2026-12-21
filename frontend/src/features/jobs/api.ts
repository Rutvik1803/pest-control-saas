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

export type JobSummary = components['schemas']['JobSummary']
export type JobChange = components['schemas']['JobChange']

/** The server returns jobs 50 at a time, soonest first, jobs without a date last. */
export const JOBS_PAGE_SIZE = 50

export type JobFilters = {
  status?: JobSummary['status']
  dateFrom?: string
  dateTo?: string
  technicianId?: number
  confirmed?: boolean
}

export function listJobs(params: JobFilters & { offset: number; signal?: AbortSignal }): Promise<JobSummary[]> {
  return unwrap(
    client.GET('/jobs', {
      params: {
        query: {
          status: params.status,
          date_from: params.dateFrom,
          date_to: params.dateTo,
          technician_id: params.technicianId,
          confirmed: params.confirmed,
          limit: JOBS_PAGE_SIZE,
          offset: params.offset,
        },
      },
      signal: params.signal,
    }),
  )
}

/** Send only what changed. A technician or a date can be changed but never cleared. */
export function updateJob(id: number, patch: JobChange): Promise<Job> {
  return unwrap(client.PATCH('/jobs/{job_id}', { params: { path: { job_id: id } }, body: patch }))
}

export function cancelJob(id: number): Promise<Job> {
  return unwrap(client.POST('/jobs/{job_id}/cancel', { params: { path: { job_id: id } } }))
}

/** Records that the customer said yes (read in WhatsApp or heard on the phone). Sends nothing to the customer. */
export function confirmJob(id: number): Promise<Job> {
  return unwrap(client.POST('/jobs/{job_id}/confirm', { params: { path: { job_id: id } } }))
}

export function unconfirmJob(id: number): Promise<Job> {
  return unwrap(client.POST('/jobs/{job_id}/unconfirm', { params: { path: { job_id: id } } }))
}
