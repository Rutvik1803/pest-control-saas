import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatRupees, formatShortDate, warrantyTimeLeft } from '@/lib/format'

import { listCustomerJobs, listWarranties, type JobSummary, type Warranty } from './api'
import { newestFirst } from './newestFirst'

function Badge({ tone, children }: { tone: 'success' | 'warning' | 'info' | 'quiet'; children: ReactNode }) {
  const style = { success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', info: 'bg-info-soft text-info', quiet: 'bg-muted text-muted-foreground' }[tone]
  return <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-sm font-medium', style)}>{children}</span>
}

/** One part of the history. It loads, fails and retries on its own, so a problem here never hides the customer's details. */
function Section<T>({
  id, title, query, empty, children,
}: {
  id: string
  title: string
  query: { isPending: boolean; isError: boolean; data: T[] | undefined; error: Error | null; refetch: () => unknown }
  empty: string
  children: (rows: T[]) => ReactNode
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {query.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Loading {title.toLowerCase()}…
        </p>
      ) : query.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error?.message}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : query.data && query.data.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-base text-muted-foreground">{empty}</p>
      ) : (
        query.data && children(query.data)
      )}
    </section>
  )
}

const WARRANTY_BADGE = { active: ['success', 'Active'], expiring: ['warning', 'Ending soon'], expired: ['quiet', 'Ended'] } as const

function WarrantyRow({ warranty }: { warranty: Warranty }) {
  const [tone, label] = WARRANTY_BADGE[warranty.status]
  return (
    <li className="rounded-xl border p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-base font-semibold break-words">{warranty.service_name}</p>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <p className="text-base">
        Ends {formatShortDate(warranty.warranty_ends_on)} · {warrantyTimeLeft(warranty.days_left)}
      </p>
      <p className="text-base text-muted-foreground">{warranty.warranty_months} months warranty</p>
    </li>
  )
}

export function WarrantiesSection({ customerId }: { customerId: number }) {
  const query = useQuery({ queryKey: ['customer', customerId, 'warranties'], queryFn: ({ signal }) => listWarranties(customerId, signal) })
  return (
    <Section id="warranties-heading" title="Warranties" query={query} empty="No warranties yet. A warranty starts when a job is finished.">
      {(rows) => (
        <ul className="flex flex-col gap-3">
          {rows.map((w) => (
            <WarrantyRow key={`${w.job_id}-${w.service_name}`} warranty={w} />
          ))}
        </ul>
      )}
    </Section>
  )
}

const JOB_BADGE = { quoted: ['info', 'Quote'], scheduled: ['info', 'Scheduled'], completed: ['success', 'Done'], cancelled: ['quiet', 'Cancelled'] } as const

function VisitRow({ job }: { job: JobSummary }) {
  const [tone, label] = JOB_BADGE[job.status]
  return (
    <li className="rounded-xl border p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-base font-semibold">{job.scheduled_date ? formatShortDate(job.scheduled_date) : 'Not scheduled yet'}</p>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <p className="text-base">
        {formatRupees(job.total_amount)} · {job.technician ? job.technician.name : 'No technician yet'}
      </p>
      {job.status === 'scheduled' && job.customer_confirmed ? <p className="text-base text-success">Customer confirmed</p> : null}
    </li>
  )
}

export function VisitsSection({ customerId }: { customerId: number }) {
  const query = useQuery({ queryKey: ['customer', customerId, 'jobs'], queryFn: ({ signal }) => listCustomerJobs(customerId, signal) })
  return (
    <Section id="visits-heading" title="Visits" query={query} empty="No visits yet. Jobs for this customer will show here.">
      {(rows) => (
        <ul className="flex flex-col gap-3">
          {newestFirst(rows).map((job) => (
            <VisitRow key={job.id} job={job} />
          ))}
        </ul>
      )}
    </Section>
  )
}
