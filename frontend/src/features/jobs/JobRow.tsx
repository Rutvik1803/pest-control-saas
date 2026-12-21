import { Phone } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/Badge'
import { formatRupees, formatWeekdayDate } from '@/lib/format'
import { telHref } from '@/lib/phone'

import type { JobSummary } from './api'
import { JOB_STATUS } from './status'

/** One job in a list. The whole card opens the job; the call link sits above it so a tap on the number still calls. */
export function JobRow({ job, showDate }: { job: JobSummary; showDate: boolean }) {
  const [tone, label] = JOB_STATUS[job.status]
  const call = job.status === 'scheduled' ? telHref(job.customer.phone) : null
  const when = job.scheduled_date ? formatWeekdayDate(job.scheduled_date) : 'Not scheduled yet'
  return (
    <li className="relative rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          {/* The whole card is the tap area for this link. */}
          <Link to={`/jobs/${job.id}`} className="after:absolute after:inset-0 after:rounded-xl">
            {job.customer.name}
          </Link>
        </p>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <p className="text-base break-words">
        {showDate ? `${when} · ` : ''}
        {job.technician ? job.technician.name : 'No technician yet'}
        {job.customer.area ? ` · ${job.customer.area}` : ''}
      </p>
      <p className="text-base">
        {formatRupees(job.total_amount)}
        {job.status === 'scheduled' ? (
          job.customer_confirmed ? (
            <span className="text-success"> · Customer confirmed</span>
          ) : (
            <span className="text-warning"> · Not confirmed yet</span>
          )
        ) : null}
      </p>
      {call ? (
        <a href={call} aria-label={`Call ${job.customer.name} on ${job.customer.phone}`} className="relative z-10 mt-1 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
          <Phone aria-hidden className="size-4" />
          {job.customer.phone}
        </a>
      ) : null}
    </li>
  )
}
