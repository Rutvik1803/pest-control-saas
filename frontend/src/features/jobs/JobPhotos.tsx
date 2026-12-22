import { PhotoSection } from '@/features/photos/PhotoSection'
import type { PhotoSource } from '@/features/photos/types'

import { deletePhoto, listJobPhotos, uploadJobPhoto, type Job } from './api'

/** The photos on a job, for the office: see them, add some (for a visit being done or finished), and delete one. */
export function JobPhotos({ job }: { job: Job }) {
  const source: PhotoSource = {
    key: ['job', job.id, 'photos'],
    list: (signal) => listJobPhotos(job.id, signal),
    upload: (photo) => uploadJobPhoto(job.id, photo),
    remove: (photoId) => deletePhoto(photoId),
    // The server takes photos for a scheduled or finished job only; a cancelled job keeps the ones it has.
    canAdd: job.status === 'scheduled' || job.status === 'completed',
    privacy: "Photos are private to your team. They are not shown on the customer's service report.",
  }
  return <PhotoSection source={source} />
}
