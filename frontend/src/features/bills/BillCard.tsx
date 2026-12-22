import { useQuery } from '@tanstack/react-query'
import { Receipt } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'
import type { Job } from '@/features/jobs/api'
import { formatRupees } from '@/lib/format'

import { findJobBill } from './api'
import { useMakeBill } from './useMakeBill'

/** On a finished job: the bill, or the way to make it. A job has at most one bill, and a bill cannot be removed. */
export function BillCard({ job }: { job: Job }) {
  const key = ['bill-of-job', job.id] as const
  const bill = useQuery({ queryKey: key, queryFn: ({ signal }) => findJobBill(job.id, signal) })

  const { make, pending, problem } = useMakeBill(job.id)

  return (
    <section aria-labelledby="bill" className="rounded-xl border p-4">
      <h2 id="bill" className="mb-2 text-lg font-semibold">
        Bill
      </h2>
      {bill.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Checking for a bill…
        </p>
      ) : bill.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-lg bg-destructive-soft p-3">
          <p className="text-base font-medium text-destructive">{bill.error.message}</p>
          <Button onClick={() => void bill.refetch()}>Try again</Button>
        </div>
      ) : bill.data ? (
        <div className="flex flex-col gap-3">
          <p className="flex flex-wrap items-center gap-3 text-base">
            <span className="font-semibold">{bill.data.invoice_number}</span>
            <span className="tabular-nums">{formatRupees(bill.data.amount)}</span>
            <Badge tone={bill.data.status === 'paid' ? 'success' : 'warning'}>{bill.data.status === 'paid' ? 'Paid' : 'Not paid yet'}</Badge>
          </p>
          <Button asChild size="lg" variant="outline" className="w-full sm:w-auto">
            <Link to={`/money/bills/${bill.data.id}`}>
              <Receipt aria-hidden />
              Open the bill
            </Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-base">This job is finished and has no bill yet. Making the bill gives it the next bill number, and a bill cannot be removed.</p>
          {problem ? (
            <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
              {problem}
            </p>
          ) : null}
          <Button size="lg" className="w-full sm:w-auto" disabled={pending} onClick={make}>
            <Receipt aria-hidden />
            {pending ? 'Making the bill…' : 'Make the bill'}
          </Button>
        </div>
      )}
    </section>
  )
}
