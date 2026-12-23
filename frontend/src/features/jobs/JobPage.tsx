import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Phone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/PageHeader'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { BillCard } from '@/features/bills/BillCard'
import { showArea } from '@/features/quote/quoteInput'
import { formatLongDate, formatRupees, formatShortDate } from '@/lib/format'
import { telHref } from '@/lib/phone'
import { usePageTitle } from '@/lib/usePageTitle'

import { getJob, parseJobId } from './api'
import { JobActions } from './JobActions'
import { JobPhotos } from './JobPhotos'
import { ServiceReportCard } from './ServiceReportCard'
import { JOB_STATUS } from './status'

function NotFound() {
  return (
    <>
      <PageHeader title="Job not found" />
      <p className="mb-4 text-base">We could not find that job.</p>
      <Button asChild variant="outline" size="lg">
        <Link to="/jobs">Back to jobs</Link>
      </Button>
    </>
  )
}

export function JobPage() {
  const id = parseJobId(useParams().id)
  const user = useSignedInUser()
  const location = useLocation()
  const navigate = useNavigate()
  const query = useQuery({ queryKey: ['job', id], queryFn: ({ signal }) => getJob(id as number, signal), enabled: id !== null, staleTime: 15_000 })
  const job = query.data
  usePageTitle(job ? `Job for ${job.customer.name}` : 'Job')

  // "Job created" arrives once, from the new-job form. Keep it on screen, then clear it from the history entry.
  const [arrival] = useState(() => (location.state ?? {}) as { created?: boolean; saved?: boolean })
  const [created, savedFromEdit] = [Boolean(arrival.created), Boolean(arrival.saved)]
  useEffect(() => {
    if (created || savedFromEdit) navigate(location.pathname, { replace: true, state: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival
  const [done, setDone] = useState<string | null>(null) // what the person just did on this page

  if (id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)) return <NotFound />

  const back = (
    <Button asChild variant="ghost" className="-ml-3 mb-2">
      <Link to="/jobs">
        <ArrowLeft aria-hidden />
        Jobs
      </Link>
    </Button>
  )

  if (!job) {
    return (
      <>
        {back}
        {query.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
            <p className="text-base font-medium text-destructive">{query.error.message}</p>
            <Button onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="text-base text-muted-foreground">
            Loading the job…
          </p>
        )}
      </>
    )
  }

  const [tone, label] = JOB_STATUS[job.status]
  const phone = telHref(job.customer.phone)
  return (
    <>
      {back}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{job.scheduled_date ? formatLongDate(job.scheduled_date) : 'Not scheduled yet'}</h1>
        <Badge tone={tone}>{label}</Badge>
      </div>

      {done ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          {done}
        </p>
      ) : created ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          {job.status === 'scheduled' ? 'Job scheduled.' : 'Quote saved. Add a technician and a date to schedule it.'}
        </p>
      ) : savedFromEdit ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Saved.
        </p>
      ) : null}

      <div className="flex max-w-2xl flex-col gap-6">
        <section aria-labelledby="who" className="rounded-xl border p-4">
          <h2 id="who" className="sr-only">
            Customer and technician
          </h2>
          <dl className="flex flex-col gap-3">
            <div>
              <dt className="text-base text-muted-foreground">Customer</dt>
              <dd className="text-base break-words">
                <Link to={`/customers/${job.customer.id}`} className="inline-flex min-h-11 max-w-full items-center font-semibold text-primary underline-offset-4 hover:underline">
                  <span className="min-w-0 break-words">{job.customer.name}</span>
                </Link>
                {job.customer.area ? <span className="text-muted-foreground"> · {job.customer.area}</span> : null}
              </dd>
              {phone ? (
                <dd>
                  <a href={phone} aria-label={`Call ${job.customer.name} on ${job.customer.phone}`} className="inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
                    <Phone aria-hidden className="size-4" />
                    {job.customer.phone}
                  </a>
                </dd>
              ) : null}
            </div>
            <div>
              <dt className="text-base text-muted-foreground">Technician</dt>
              <dd className="text-base break-words">{job.technician ? job.technician.name : 'No technician yet'}</dd>
            </div>
            {job.status === 'scheduled' ? (
              <div>
                <dt className="text-base text-muted-foreground">Customer confirmed the visit</dt>
                <dd className="text-base">{job.customer_confirmed ? 'Yes' : 'Not yet'}</dd>
              </div>
            ) : null}
            {job.notes ? (
              <div>
                <dt className="text-base text-muted-foreground">Notes for the technician</dt>
                <dd className="text-base break-words whitespace-pre-wrap">{job.notes}</dd>
              </div>
            ) : null}
          </dl>
        </section>

        <section aria-labelledby="work" className="rounded-xl border p-4">
          <h2 id="work" className="mb-3 text-lg font-semibold">
            The work and the price
          </h2>
          <ul className="mb-4 flex flex-col gap-3">
            {job.items.map((item, index) => (
              <li key={`${item.service_id}-${index}`} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-base font-medium break-words">{item.service_name}</span>
                  <span className="block text-base text-muted-foreground">
                    {showArea(item.area_sqft)} sq ft × {formatRupees(item.rate_per_sqft)} · {item.warranty_months === 0 ? 'no warranty' : `${item.warranty_months} months warranty`}
                    {item.warranty_ends_on ? ` (ends ${formatShortDate(item.warranty_ends_on)})` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-base font-medium">{formatRupees(item.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-3">
            <span className="text-lg font-semibold">Total</span>
            <span className="text-2xl font-semibold tabular-nums">{formatRupees(job.total_amount)}</span>
          </p>
          {/* Only the owner is sent the technician's pay; for staff it is null and nothing is drawn. */}
          {user.role === 'owner' && typeof job.technician_cut === 'string' ? (
            <p className="mt-3 flex justify-between gap-3 border-t pt-3 text-base">
              <span>Technician pay for this job</span>
              <span className="font-medium tabular-nums">{formatRupees(job.technician_cut)}</span>
            </p>
          ) : null}
          <p className="mt-3 text-base text-muted-foreground">The price is fixed when the job is made. Later price changes do not change it.</p>
        </section>

        {job.status !== 'quoted' ? <JobPhotos job={job} /> : null}

        {job.status === 'quoted' || job.status === 'scheduled' ? <JobActions job={job} onDone={setDone} /> : null}

        {job.status === 'completed' ? (
          <section aria-labelledby="done" className="rounded-xl border p-4">
            <h2 id="done" className="mb-2 text-lg font-semibold">
              Done
            </h2>
            <p className="text-base break-words whitespace-pre-wrap">{job.completion_notes ?? 'No notes were left.'}</p>
          </section>
        ) : null}

        {job.status === 'completed' ? <BillCard job={job} /> : null}

        {job.status === 'completed' ? <ServiceReportCard job={job} /> : null}
      </div>
    </>
  )
}
