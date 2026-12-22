import { BASE_URL, client, unwrap, uploadClient } from '@/api/client'
import type { components } from '@/api/schema'
import { photoForm } from '@/features/photos/photoForm'
import type { Photo } from '@/features/photos/types'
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
  /** false = no bill yet (with status completed: the finished jobs still to be billed); true = has a bill. */
  invoiced?: boolean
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
          invoiced: params.invoiced,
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

/** The photos on any job in the business (office). */
export function listJobPhotos(id: number, signal?: AbortSignal): Promise<Photo[]> {
  return unwrap(client.GET('/jobs/{job_id}/photos', { params: { path: { job_id: id } }, signal }))
}

/** The office adds a photo for a scheduled or finished job. Uses the client with the longer time limit. */
export function uploadJobPhoto(id: number, photo: Blob): Promise<Photo> {
  return unwrap(
    uploadClient.POST('/jobs/{job_id}/photos', {
      params: { path: { job_id: id } },
      body: { file: photo as unknown as string }, // the generated type says string; a form takes the file itself
      bodySerializer: () => photoForm(photo),
    }),
  )
}

/** Deletes a photo and its file for good (office). */
export async function deletePhoto(photoId: number): Promise<void> {
  await unwrap(client.DELETE('/photos/{photo_id}', { params: { path: { photo_id: photoId } } }))
}

/** Where the printable service report is (a page for the customer; it opens in a new tab and needs the sign-in cookie). */
export function reportHref(jobId: number): string {
  return `${BASE_URL}/jobs/${Math.trunc(jobId)}/report`
}
