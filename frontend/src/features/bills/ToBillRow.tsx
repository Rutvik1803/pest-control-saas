import { Receipt } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import type { JobSummary } from '@/features/jobs/api'
import { formatRupees, formatWeekdayDate } from '@/lib/format'

import { useMakeBill } from './useMakeBill'

/** A finished job with no bill yet. The card opens the job; the button makes the bill right here (it sits above the card's link). */
export function ToBillRow({ job }: { job: JobSummary }) {
  const { make, pending, problem } = useMakeBill(job.id)
  return (
    <li className="relative rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <p className="min-w-0 text-lg font-semibold break-words">
        <Link to={`/jobs/${job.id}`} className="after:absolute after:inset-0 after:rounded-xl">
          {job.customer.name}
        </Link>
      </p>
      <p className="text-base break-words">
        {job.scheduled_date ? `Visit on ${formatWeekdayDate(job.scheduled_date)} · ` : ''}
        <span className="font-medium tabular-nums">{formatRupees(job.total_amount)}</span>
      </p>
      {problem ? (
        <p role="alert" className="relative z-10 mt-2 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {problem}
        </p>
      ) : null}
      <Button size="lg" className="relative z-10 mt-3 w-full sm:w-auto" disabled={pending} onClick={make} aria-label={`Make the bill for ${job.customer.name}`}>
        <Receipt aria-hidden />
        {pending ? 'Making the bill…' : 'Make the bill'}
      </Button>
    </li>
  )
}
