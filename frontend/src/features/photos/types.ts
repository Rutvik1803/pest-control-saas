import type { components } from '@/api/schema'

export type Photo = components['schemas']['PhotoOut']

/**
 * Where a visit's photos come from and go to. The technician and the office use different server addresses
 * (and different rules), so the photo area is told what to call instead of knowing.
 */
export type PhotoSource = {
  /** The cache key for this list of photos. */
  key: readonly unknown[]
  list: (signal?: AbortSignal) => Promise<Photo[]>
  upload: (photo: Blob) => Promise<Photo>
  /** Present only for people who may delete a photo (the office). */
  remove?: (photoId: number) => Promise<void>
  /** False when the server would refuse a new photo (a quote, or a cancelled job): existing photos are still shown. */
  canAdd: boolean
  /** One sentence on who can see the photos. */
  privacy: string
}
