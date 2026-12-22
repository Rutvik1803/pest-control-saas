import { BASE_URL } from '@/api/client'

/** Where a photo can be shown or opened. Built from the number only, never from text the server sent. Needs the sign-in cookie. */
export function photoSrc(photoId: number): string {
  return `${BASE_URL}/photos/${Math.trunc(photoId)}`
}
