import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useRef, useState } from 'react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { fitPhotos, MAX_PHOTOS_PER_JOB, PHOTO_ACCEPT, photoProblem } from './photoRules'
import { photoSrc } from './photoSrc'
import { shrinkPhoto } from './shrinkPhoto'
import type { Photo, PhotoSource } from './types'

type Attempt = { key: number; blob: Blob; state: 'sending' | 'failed'; problem?: string }

function reason(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}

/** One photo: tap to open it full size in a new tab; the office can also delete it (after a second, clear question). */
function Thumbnail({ photo, number, onDelete }: { photo: Photo; number: number; onDelete: ((photo: Photo) => void) | undefined }) {
  const [broken, setBroken] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      {broken ? (
        <div className="flex aspect-square items-center justify-center rounded-lg border bg-muted p-2 text-center text-base">Photo {number} cannot be shown</div>
      ) : (
        <a href={photoSrc(photo.id)} target="_blank" rel="noopener noreferrer" aria-label={`Open photo ${number} full size`} className="block rounded-lg">
          <img src={photoSrc(photo.id)} alt={`Photo ${number}`} loading="lazy" onError={() => setBroken(true)} className="aspect-square w-full rounded-lg border object-cover" />
        </a>
      )}
      {photo.uploaded_by_name ? <p className="text-base break-words text-muted-foreground">Added by {photo.uploaded_by_name}</p> : null}
      {onDelete ? (
        <Button variant="outline" onClick={() => onDelete(photo)} aria-label={`Delete photo ${number}`}>
          Delete
        </Button>
      ) : null}
    </div>
  )
}

/** The photos on a visit: take or choose some, see them as they are added, try again if one fails, and (office) delete one. */
export function PhotoSection({ source }: { source: PhotoSource }) {
  const queryClient = useQueryClient()
  const key = source.key
  const photos = useQuery({ queryKey: key, queryFn: ({ signal }) => source.list(signal) })
  const input = useRef<HTMLInputElement>(null)
  const nextKey = useRef(0)
  const oneAtATime = useOneAtATime()
  const deleting = useOneAtATime()
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [asking, setAsking] = useState<Photo | null>(null)
  const [deleteProblem, setDeleteProblem] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  const have = photos.data?.length ?? 0
  const sending = attempts.filter((a) => a.state === 'sending').length
  const full = have >= MAX_PHOTOS_PER_JOB

  const patch = (attempt: number, change: Partial<Attempt> | null) =>
    setAttempts((all) => (change === null ? all.filter((a) => a.key !== attempt) : all.map((a) => (a.key === attempt ? { ...a, ...change } : a))))

  /** Sends one photo, and either puts it in the list or leaves a failed line with the reason and a way to retry. */
  async function send(attempt: number, blob: Blob) {
    try {
      const saved = await source.upload(blob)
      queryClient.setQueryData<Photo[]>(key, (old) => [...(old ?? []), saved])
      patch(attempt, null)
    } catch (error) {
      const problem = reason(error)
      if (problem === null) return patch(attempt, null)
      patch(attempt, { state: 'failed', problem })
    }
  }

  async function addAll(files: File[]) {
    setNotice(null)
    const usable: File[] = []
    const problems: string[] = []
    for (const file of files) {
      const problem = photoProblem(file)
      if (problem) problems.push(problem)
      else usable.push(file)
    }
    const { fits, left } = fitPhotos(usable, have, sending)
    if (left > 0) problems.push(`A visit can have at most ${MAX_PHOTOS_PER_JOB} photos, so ${left} ${left === 1 ? 'was' : 'were'} not added.`)
    if (problems.length > 0) setNotice([...new Set(problems)].join(' '))
    if (fits.length === 0) return
    if (!oneAtATime.start()) return
    try {
      for (const file of fits) {
        const attempt = ++nextKey.current
        setAttempts((all) => [...all, { key: attempt, blob: file, state: 'sending' }])
        const small = await shrinkPhoto(file) // one at a time: gentle on a phone's memory and on a slow connection
        patch(attempt, { blob: small })
        await send(attempt, small)
      }
    } finally {
      oneAtATime.finish()
    }
  }

  async function retry(attempt: Attempt) {
    if (!oneAtATime.start()) return
    patch(attempt.key, { state: 'sending' })
    try {
      await send(attempt.key, attempt.blob)
    } finally {
      oneAtATime.finish()
    }
  }

  async function remove(photo: Photo) {
    if (!source.remove || !deleting.start()) return
    setRemoving(true)
    setDeleteProblem(null)
    try {
      await source.remove(photo.id)
      queryClient.setQueryData<Photo[]>(key, (old) => (old ?? []).filter((p) => p.id !== photo.id))
      setAsking(null)
    } catch (error) {
      const problem = reason(error)
      if (error instanceof ApiError && error.status === 404) {
        // Already gone (someone else deleted it): the list catches up, and there is nothing left to ask about.
        setAsking(null)
        void queryClient.invalidateQueries({ queryKey: key })
      } else if (problem) setDeleteProblem(problem)
    } finally {
      setRemoving(false)
      deleting.finish()
    }
  }

  const list = photos.data ?? []
  return (
    <section aria-labelledby="photos" className="rounded-xl border p-4">
      <h2 id="photos" className="mb-1 text-lg font-semibold">
        Photos
      </h2>
      <p className="mb-3 text-base text-muted-foreground">
        {have === 0 ? 'No photos yet.' : `${have} of ${MAX_PHOTOS_PER_JOB} photos added.`} {source.privacy}
      </p>

      {photos.isError ? (
        <div role="alert" className="mb-3 flex flex-col items-start gap-3 rounded-lg bg-destructive-soft p-3">
          <p className="text-base font-medium text-destructive">{photos.error.message}</p>
          <Button onClick={() => void photos.refetch()}>Try again</Button>
        </div>
      ) : null}

      {have > 0 ? (
        <ul className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {list.map((photo, index) => (
            <li key={photo.id} className={asking?.id === photo.id ? 'col-span-full min-w-0' : 'min-w-0'}>
              {asking?.id === photo.id ? (
                <div role="group" aria-label={`Confirm deleting photo ${index + 1}`} className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
                  <p className="text-base font-medium text-destructive">Delete photo {index + 1} for good? This cannot be undone.</p>
                  {deleteProblem ? (
                    <p role="alert" className="text-base font-medium text-destructive">
                      {deleteProblem}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-3">
                    <Button variant="destructive" size="lg" disabled={removing} onClick={() => void remove(photo)}>
                      {removing ? 'Deleting…' : 'Yes, delete it'}
                    </Button>
                    <Button variant="outline" size="lg" disabled={removing} onClick={() => setAsking(null)}>
                      Keep it
                    </Button>
                  </div>
                </div>
              ) : (
                <Thumbnail
                  photo={photo}
                  number={index + 1}
                  onDelete={source.remove ? (chosen) => { setDeleteProblem(null); setAsking(chosen) } : undefined}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {attempts.length > 0 ? (
        <ul className="mb-3 flex flex-col gap-2">
          {attempts.map((attempt) => (
            <li key={attempt.key} className="rounded-lg border p-3">
              {attempt.state === 'sending' ? (
                <p role="status" className="text-base">
                  Adding a photo…
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  <p role="alert" className="text-base font-medium text-destructive">
                    A photo could not be added: {attempt.problem}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" disabled={sending > 0} onClick={() => void retry(attempt)}>
                      Try this photo again
                    </Button>
                    <Button variant="ghost" onClick={() => patch(attempt.key, null)}>
                      Forget this photo
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {notice ? (
        <p role="status" className="mb-3 rounded-lg bg-warning-soft p-3 text-base font-medium text-warning">
          {notice}
        </p>
      ) : null}

      {source.canAdd ? (
        <>
          <input
            ref={input}
            type="file"
            accept={PHOTO_ACCEPT}
            multiple
            hidden
            aria-hidden
            tabIndex={-1}
            data-testid="photo-input"
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? [])
              event.target.value = '' // so choosing the same photo again still counts
              if (chosen.length > 0) void addAll(chosen)
            }}
          />
          <Button size="lg" variant="outline" className="w-full sm:w-auto" disabled={full || sending > 0} onClick={() => input.current?.click()}>
            <Camera aria-hidden />
            {sending > 0 ? 'Adding photos…' : full ? `All ${MAX_PHOTOS_PER_JOB} photos added` : have === 0 ? 'Add photos' : 'Add more photos'}
          </Button>
        </>
      ) : (
        <p className="text-base text-muted-foreground">New photos cannot be added to this job.</p>
      )}
    </section>
  )
}
