import { BASE_URL, client, unwrap, uploadClient } from '@/api/client'
import type { components } from '@/api/schema'

export type MyJob = components['schemas']['MyJob']
export type MyPhoto = components['schemas']['PhotoOut']

/**
 * The signed-in technician's own visits for today, as the BUSINESS counts "today" (the server decides, not the phone).
 * The answer has no prices and no pay: the server never sends them to a technician.
 */
export function listMyJobs(signal?: AbortSignal): Promise<MyJob[]> {
  return unwrap(client.GET('/my/jobs', { signal }))
}

/** One of my visits. A visit that is someone else's looks exactly like one that does not exist (404). */
export function getMyJob(id: number, signal?: AbortSignal): Promise<MyJob> {
  return unwrap(client.GET('/my/jobs/{job_id}', { params: { path: { job_id: id } }, signal }))
}

/** "I finished this visit", with an optional note. Starts the customer's warranty; pressing it twice is safe on the server. */
export function completeMyJob(id: number, notes: string | null): Promise<MyJob> {
  return unwrap(client.POST('/my/jobs/{job_id}/complete', { params: { path: { job_id: id } }, body: { notes } }))
}

export function listMyPhotos(id: number, signal?: AbortSignal): Promise<MyPhoto[]> {
  return unwrap(client.GET('/my/jobs/{job_id}/photos', { params: { path: { job_id: id } }, signal }))
}

/** Sends one photo (the server checks it and saves a clean copy). Uses the client with the longer time limit. */
export function uploadMyPhoto(id: number, photo: Blob): Promise<MyPhoto> {
  return unwrap(
    uploadClient.POST('/my/jobs/{job_id}/photos', {
      params: { path: { job_id: id } },
      // The body is a form with one field, "file": the generated type says string, but a form takes the file itself.
      body: { file: photo as unknown as string },
      bodySerializer: () => {
        const form = new FormData()
        form.append('file', photo, 'photo.jpg')
        return form
      },
    }),
  )
}

/** Where a photo can be shown. Built from the number only, never from text the server sent. */
export function photoSrc(photoId: number): string {
  return `${BASE_URL}/photos/${Math.trunc(photoId)}`
}
