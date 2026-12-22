import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, FileText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { count, formatMomentDate, formatRupees } from '@/lib/format'
import { parseId } from '@/lib/ids'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { usePageTitle } from '@/lib/usePageTitle'

import { getReceipt, printableReceiptHref, voidReceipt } from './api'

function NotFound() {
  return (
    <>
      <PageHeader title="Receipt not found" />
      <p className="mb-4 text-base">We could not find that receipt.</p>
      <Button asChild variant="outline" size="lg">
        <Link to="/money/payouts">Back to technician pay</Link>
      </Button>
    </>
  )
}

/** One payout receipt: what was paid, for which jobs, the printable page, and (if it was a mistake) voiding it. */
export function ReceiptPage() {
  const id = parseId(useParams().id)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const lock = useOneAtATime()
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const query = useQuery({ queryKey: ['payouts', 'receipt', id], queryFn: ({ signal }) => getReceipt(id as number, signal), enabled: id !== null, staleTime: 15_000 })
  const receipt = query.data
  usePageTitle(receipt ? `Receipt ${receipt.receipt_number}` : 'Receipt')

  // "Paid." arrives once, from the page that made the payment; take it out of the history so a reload does not repeat it.
  const arrivedPaid = Boolean((location.state as { paid?: boolean } | null)?.paid)
  const [paid] = useState(arrivedPaid)
  useEffect(() => {
    if (arrivedPaid) navigate(location.pathname, { replace: true, state: null })
  }, [arrivedPaid, location.pathname, navigate])

  const voiding = useMutation({
    mutationFn: () => voidReceipt(id as number),
    onSuccess: (updated) => {
      queryClient.setQueryData(['payouts', 'receipt', id], updated)
      void queryClient.invalidateQueries({ queryKey: ['payouts', 'summary'] })
      void queryClient.invalidateQueries({ queryKey: ['payouts', 'history'] })
      void queryClient.invalidateQueries({ queryKey: ['payouts', 'jobs'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      setAsking(false)
      setMessage(`Receipt ${updated.receipt_number} was voided. Its ${count(updated.jobs, 'job')} ${updated.jobs === 1 ? 'is' : 'are'} owed again.`)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: ['payouts', 'receipt', id] }) // already voided elsewhere
    },
    onSettled: lock.finish,
  })
  const problem = voiding.isError ? (voiding.error instanceof ApiError ? (voiding.error.status === 401 ? null : voiding.error.message) : 'Something went wrong. Please try again.') : null

  if (id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)) return <NotFound />
  if (query.isError && !receipt) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    )
  }
  if (!receipt) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        Loading the receipt…
      </p>
    )
  }

  const voided = receipt.voided_at !== null
  return (
    <>
      <Link to="/money/payouts" className="mb-4 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Technician pay
      </Link>
      <PageHeader title={receipt.receipt_number} description={receipt.technician_name} action={<Badge tone={voided ? 'quiet' : 'success'}>{voided ? 'Voided' : 'Paid'}</Badge>} />

      <div className="flex max-w-2xl flex-col gap-4">
        {message ? (
          <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            {message}
          </p>
        ) : paid ? (
          <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            Paid. Receipt {receipt.receipt_number} made.
          </p>
        ) : null}

        <p className="flex items-baseline justify-between gap-3 rounded-xl border p-4">
          <span className="text-lg font-semibold">{voided ? 'Was paid' : 'Paid'}</span>
          <span className={`text-3xl font-semibold tabular-nums ${voided ? 'line-through' : ''}`}>{formatRupees(receipt.total)}</span>
        </p>
        <p className="text-base">
          For {count(receipt.jobs, 'job')}. Paid by {receipt.paid_by_name} on {formatMomentDate(receipt.paid_at)}.
          {voided ? ` Voided${receipt.voided_by_name ? ` by ${receipt.voided_by_name}` : ''} on ${formatMomentDate(receipt.voided_at as string)}; its jobs are owed again.` : ''}
        </p>

        <section aria-labelledby="jobs" className="rounded-xl border p-4">
          <h2 id="jobs" className="mb-3 text-lg font-semibold">
            The jobs on it
          </h2>
          <ul className="flex flex-col gap-3">
            {receipt.items.map((item) => (
              <li key={item.job_id} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-base font-medium break-words">{item.customer_name}</span>
                  {item.completed_at ? <span className="block text-base text-muted-foreground">Finished {formatMomentDate(item.completed_at)}</span> : null}
                </span>
                <span className="shrink-0 text-base font-medium tabular-nums">{formatRupees(item.amount)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="print" className="rounded-xl border p-4">
          <h2 id="print" className="mb-2 text-lg font-semibold">
            Printable receipt
          </h2>
          <p className="mb-3 text-base">A page to hand to the technician: your details, the jobs and amounts, the total and signature lines{voided ? '. It is marked VOID.' : '.'}</p>
          <Button asChild size="lg" className="w-full sm:w-auto">
            <a href={printableReceiptHref(receipt.payout_id)} target="_blank" rel="noopener noreferrer">
              <FileText aria-hidden />
              Open the printable receipt
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </Button>
          <p className="mt-3 text-base text-muted-foreground">To print it or save it as a PDF, use your browser&apos;s Print or Share option on that page.</p>
        </section>

        {voided ? null : (
          <section aria-labelledby="void" className="rounded-xl border p-4">
            <h2 id="void" className="mb-2 text-lg font-semibold">
              Made by mistake?
            </h2>
            {asking ? (
              <div role="group" aria-label="Confirm voiding this receipt" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
                <p className="text-base font-medium text-destructive">
                  Void receipt {receipt.receipt_number}? It stays in the list marked VOID, and its {count(receipt.jobs, 'job')} {receipt.jobs === 1 ? 'becomes' : 'become'} owed again. It is kept in the record of changes.
                </p>
                {problem ? (
                  <p role="alert" className="text-base font-medium text-destructive">
                    {problem}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-3">
                  <Button variant="destructive" size="lg" disabled={voiding.isPending} onClick={() => lock.start() && voiding.mutate()}>
                    {voiding.isPending ? 'Saving…' : 'Yes, void it'}
                  </Button>
                  <Button variant="outline" size="lg" disabled={voiding.isPending} onClick={() => setAsking(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="ghost" size="lg" className="self-start text-destructive" onClick={() => { voiding.reset(); setAsking(true) }}>
                Void this receipt
              </Button>
            )}
          </section>
        )}
      </div>
    </>
  )
}
