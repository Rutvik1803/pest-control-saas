import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/Badge'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { count, formatMomentDate, formatRupees } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { HISTORY_PAGE_SIZE, listOwed, listReceipts, type PayoutRow, type TechnicianSummary } from './api'
import { sumAmounts } from './amounts'

function OwedRow({ row }: { row: TechnicianSummary }) {
  const owes = row.unpaid_jobs > 0
  return (
    <li className="relative rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          {owes ? (
            <Link to={`/money/payouts/technicians/${row.technician_id}`} className="after:absolute after:inset-0 after:rounded-xl">
              {row.name}
            </Link>
          ) : (
            row.name
          )}
        </p>
        {row.is_active ? null : <Badge tone="quiet">Switched off</Badge>}
      </div>
      <p className="text-base">
        {owes ? (
          <>
            <span className="font-semibold tabular-nums">{formatRupees(row.unpaid_total)}</span> owed for {count(row.unpaid_jobs, 'finished job')}
          </>
        ) : (
          'Nothing owed'
        )}
      </p>
      {row.unpaid_jobs_with_no_pay_set > 0 ? (
        <p className="text-base font-medium text-warning">
          {count(row.unpaid_jobs_with_no_pay_set, 'job')} {row.unpaid_jobs_with_no_pay_set === 1 ? 'has' : 'have'} no pay set (₹0.00)
        </p>
      ) : null}
      <p className="text-base text-muted-foreground">
        Paid so far {formatRupees(row.paid_total)} for {count(row.paid_jobs, 'job')}
      </p>
    </li>
  )
}

function ReceiptRow({ receipt }: { receipt: PayoutRow }) {
  const voided = receipt.voided_at !== null
  return (
    <li className="relative rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          <Link to={`/money/payouts/${receipt.payout_id}`} className="after:absolute after:inset-0 after:rounded-xl">
            {receipt.receipt_number}
          </Link>
        </p>
        <Badge tone={voided ? 'quiet' : 'success'}>{voided ? 'Voided' : 'Paid'}</Badge>
      </div>
      <p className="text-base break-words">{receipt.technician_name}</p>
      <p className="text-base">
        <span className="font-medium tabular-nums">{formatRupees(receipt.total)}</span> for {count(receipt.jobs, 'job')} · {formatMomentDate(receipt.paid_at)}
      </p>
    </li>
  )
}

/** Technician pay (owner only): who is owed what, and the receipts of what has been paid. */
export function PayoutsPage() {
  usePageTitle('Technician pay')
  const owed = useQuery({ queryKey: ['payouts', 'summary'], queryFn: ({ signal }) => listOwed(signal), staleTime: 15_000 })
  const receipts = useInfiniteQuery({
    queryKey: ['payouts', 'history'],
    queryFn: ({ pageParam, signal }) => listReceipts({ offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === HISTORY_PAGE_SIZE ? all.length * HISTORY_PAGE_SIZE : undefined),
    placeholderData: keepPreviousData,
  })
  const rows = receipts.data?.pages.flat() ?? []
  const totalOwed = owed.data ? sumAmounts(owed.data.map((row) => row.unpaid_total)) : null

  return (
    <>
      <Link to="/money" className="mb-4 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Money
      </Link>
      <PageHeader title="Technician pay" description={totalOwed !== null ? (totalOwed === '0.00' ? 'Nothing owed right now.' : `${formatRupees(totalOwed)} owed in all`) : undefined} />

      <section aria-labelledby="owed" className="mb-8">
        <h2 id="owed" className="mb-3 text-lg font-semibold">
          Who is owed
        </h2>
        {owed.isPending ? (
          <p role="status" className="text-base text-muted-foreground">
            Loading…
          </p>
        ) : owed.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
            <p className="text-base font-medium text-destructive">{owed.error.message}</p>
            <Button onClick={() => void owed.refetch()}>Try again</Button>
          </div>
        ) : owed.data.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-base">No technicians yet. Add one under Team, and give them a pay rate.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {owed.data.map((row) => (
              <OwedRow key={row.technician_id} row={row} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="receipts">
        <h2 id="receipts" className="mb-3 text-lg font-semibold">
          Receipts
        </h2>
        {receipts.isPending ? (
          <p role="status" className="text-base text-muted-foreground">
            Loading…
          </p>
        ) : receipts.isError && rows.length === 0 ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
            <p className="text-base font-medium text-destructive">{receipts.error.message}</p>
            <Button onClick={() => void receipts.refetch()}>Try again</Button>
          </div>
        ) : rows.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-base">No receipts yet. Paying a technician makes one.</p>
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {rows.map((receipt) => (
                <ReceiptRow key={receipt.payout_id} receipt={receipt} />
              ))}
            </ul>
            {receipts.isFetchNextPageError ? (
              <p role="alert" className="mt-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
                {receipts.error?.message}
              </p>
            ) : null}
            {receipts.hasNextPage ? (
              <Button variant="outline" size="lg" className="mt-4 w-full sm:w-auto" disabled={receipts.isFetchingNextPage} onClick={() => void receipts.fetchNextPage()}>
                {receipts.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </Button>
            ) : null}
          </>
        )}
      </section>
    </>
  )
}
