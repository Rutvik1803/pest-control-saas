import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { parseId } from '@/lib/ids'
import { formatLongDate } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { PhotoSection } from '@/features/photos/PhotoSection'
import type { PhotoSource } from '@/features/photos/types'

import { getMyJob, listMyPhotos, uploadMyPhoto } from './api'
import { FinishPanel } from './FinishPanel'
import { VisitFacts } from './VisitFacts'

/** The technician's photos for one visit: their own endpoints, no deleting, kept privately for them and the office. */
const mine = (jobId: number): PhotoSource => ({
  key: ['my-job', jobId, 'photos'],
  list: (signal) => listMyPhotos(jobId, signal),
  upload: (photo) => uploadMyPhoto(jobId, photo),
  canAdd: true,
  privacy: 'Photos are kept private and the office can see them.',
})

const BackToToday = (
  <Link to="/today" className="mb-4 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
    <ArrowLeft aria-hidden className="size-4" />
    Today
  </Link>
)

function NotFound() {
  return (
    <>
      {BackToToday}
      <PageHeader title="Visit not found" />
      <p className="text-base">We could not find that visit. It may belong to someone else, or it may have been cancelled.</p>
    </>
  )
}

/** One visit: what is needed at the door, photos, and finishing it. */
export function VisitPage() {
  const id = parseId(useParams().id)
  const [justFinished, setJustFinished] = useState(false)
  const query = useQuery({ queryKey: ['my-job', id], queryFn: ({ signal }) => getMyJob(id as number, signal), enabled: id !== null, staleTime: 15_000 })
  const job = query.data
  usePageTitle(job ? `Visit: ${job.customer.name}` : 'Visit')

  if (id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)) return <NotFound />
  if (query.isError && !job) {
    return (
      <>
        {BackToToday}
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      </>
    )
  }
  if (!job) {
    return (
      <>
        {BackToToday}
        <p role="status" className="text-base text-muted-foreground">
          Loading the visit…
        </p>
      </>
    )
  }

  const done = job.status === 'completed'
  return (
    <>
      {BackToToday}
      <PageHeader title={job.customer.name} description={job.scheduled_date ? formatLongDate(job.scheduled_date) : undefined} action={<Badge tone={done ? 'success' : 'info'}>{done ? 'Done' : 'To do'}</Badge>} />
      <div className="flex max-w-2xl flex-col gap-4">
        {justFinished ? (
          <p role="status" className="flex items-center gap-3 rounded-xl border bg-success-soft p-4 text-base font-medium text-success">
            <CheckCircle2 aria-hidden className="size-6 shrink-0" />
            Visit finished. The office can see it now.
          </p>
        ) : null}
        <section aria-label="The visit" className="flex flex-col gap-3 rounded-xl border p-4">
          <VisitFacts job={job} />
        </section>
        <PhotoSection source={mine(job.id)} />
        {done ? null : <FinishPanel job={job} onDone={() => setJustFinished(true)} />}
      </div>
    </>
  )
}
