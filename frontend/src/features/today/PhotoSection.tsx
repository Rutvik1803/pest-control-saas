import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useRef, useState } from 'react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { listMyPhotos, photoSrc, uploadMyPhoto, type MyPhoto } from './api'
import { fitPhotos, MAX_PHOTOS_PER_JOB, PHOTO_ACCEPT, photoProblem } from './photoRules'
import { shrinkPhoto } from './shrinkPhoto'

type Attempt = { key: number; blob: Blob; state: 'sending' | 'failed'; problem?: string }

function reason(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}

function Thumbnail({ photo, number }: { photo: MyPhoto; number: number }) {
  const [broken, setBroken] = useState(false)
  return broken ? (
    <div className="flex aspect-square items-center justify-center rounded-lg border bg-muted p-2 text-center text-base">Photo {number} cannot be shown</div>
  ) : (
    <img src={photoSrc(photo.id)} alt={`Photo ${number}`} loading="lazy" onError={() => setBroken(true)} className="aspect-square w-full rounded-lg border object-cover" />
  )
}

/** The photos on a visit: take or choose some, see them as they are added, and try again if one fails. */
export function PhotoSection({ jobId }: { jobId: number }) {
  const queryClient = useQueryClient()
  const key = ['my-job', jobId, 'photos'] as const
  const photos = useQuery({ queryKey: key, queryFn: ({ signal }) => listMyPhotos(jobId, signal) })
  const input = useRef<HTMLInputElement>(null)
  const nextKey = useRef(0)
  const oneAtATime = useOneAtATime()
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  const have = photos.data?.length ?? 0
  const sending = attempts.filter((a) => a.state === 'sending').length
  const full = have >= MAX_PHOTOS_PER_JOB

  const patch = (attempt: number, change: Partial<Attempt> | null) =>
    setAttempts((all) => (change === null ? all.filter((a) => a.key !== attempt) : all.map((a) => (a.key === attempt ? { ...a, ...change } : a))))

  /** Sends one photo, and either puts it in the list or leaves a failed line with the reason and a way to retry. */
  async function send(attempt: number, blob: Blob) {
    try {
      const saved = await uploadMyPhoto(jobId, blob)
      queryClient.setQueryData<MyPhoto[]>(key, (old) => [...(old ?? []), saved])
      patch(attempt, null)
    } catch (error) {
      const problem = reason(error)
      if (problem === null) return patch(attempt, null)
      patch(attempt, { state: 'failed', problem })
      if (error instanceof ApiError && error.status === 404) void queryClient.invalidateQueries({ queryKey: ['my-job', jobId] })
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

  return (
    <section aria-labelledby="photos" className="rounded-xl border p-4">
      <h2 id="photos" className="mb-1 text-lg font-semibold">
        Photos
      </h2>
      <p className="mb-3 text-base text-muted-foreground">
        {have === 0 ? 'No photos yet.' : `${have} of ${MAX_PHOTOS_PER_JOB} photos added.`} Photos are kept private and the office can see them.
      </p>

      {photos.isError ? (
        <div role="alert" className="mb-3 flex flex-col items-start gap-3 rounded-lg bg-destructive-soft p-3">
          <p className="text-base font-medium text-destructive">{photos.error.message}</p>
          <Button onClick={() => void photos.refetch()}>Try again</Button>
        </div>
      ) : null}

      {have > 0 ? (
        <ul className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {(photos.data ?? []).map((photo, index) => (
            <li key={photo.id} className="min-w-0">
              <Thumbnail photo={photo} number={index + 1} />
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
    </section>
  )
}
