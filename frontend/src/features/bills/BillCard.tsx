import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Receipt } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'
import type { Job } from '@/features/jobs/api'
import { formatRupees } from '@/lib/format'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { createBill, findJobBill, summaryOf } from './api'

/** On a finished job: the bill, or the way to make it. A job has at most one bill, and a bill cannot be removed. */
export function BillCard({ job }: { job: Job }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const oneAtATime = useOneAtATime()
  const key = ['bill-of-job', job.id] as const
  const bill = useQuery({ queryKey: key, queryFn: ({ signal }) => findJobBill(job.id, signal) })

  const make = useMutation({
    mutationFn: () => createBill(job.id),
    onSuccess: (made) => {
      queryClient.setQueryData(key, summaryOf(made))
      void queryClient.invalidateQueries({ queryKey: ['bills'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      navigate(`/money/bills/${made.id}`, { state: { made: true } })
    },
    onError: (error) => {
      // "This job already has a bill" (someone made it a moment ago): show it, and look again so the card catches up.
      if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: key })
    },
    onSettled: oneAtATime.finish,
  })
  const problem = make.isError ? (make.error instanceof ApiError ? (make.error.status === 401 ? null : make.error.message) : 'Something went wrong. Please try again.') : null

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
          <Button size="lg" className="w-full sm:w-auto" disabled={make.isPending} onClick={() => oneAtATime.start() && make.mutate()}>
            <Receipt aria-hidden />
            {make.isPending ? 'Making the bill…' : 'Make the bill'}
          </Button>
        </div>
      )}
    </section>
  )
}
