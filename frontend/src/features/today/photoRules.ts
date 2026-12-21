/**
 * What the server takes for photos (backend: app/config.py and app/images.py). The server checks every photo itself;
 * these only save a person a wasted wait, and tell them in words why a photo was not added.
 */
export const MAX_PHOTOS_PER_JOB = 12
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const PHOTO_ACCEPT = ALLOWED_PHOTO_TYPES.join(',')

/** A reason the photo cannot be added, in words, or null if it looks fine. */
export function photoProblem(file: Pick<File, 'type' | 'size'>): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(file.type)) return 'Only JPEG, PNG or WebP photos can be added.'
  if (file.size === 0) return 'That photo is empty.'
  return null
}

/** Of the photos chosen, how many fit on the job (the rest are left out, and the person is told). */
export function fitPhotos<T>(chosen: T[], alreadyThere: number, inProgress = 0): { fits: T[]; left: number } {
  const room = Math.max(0, MAX_PHOTOS_PER_JOB - alreadyThere - inProgress)
  return { fits: chosen.slice(0, room), left: Math.max(0, chosen.length - room) }
}
