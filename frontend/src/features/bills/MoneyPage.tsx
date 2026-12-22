import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Search, Users, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { JOBS_PAGE_SIZE, listJobs } from '@/features/jobs/api'
import { fetchOverview } from '@/features/overview/api'
import { formatRupees } from '@/lib/format'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { usePageTitle } from '@/lib/usePageTitle'

import { BILLS_PAGE_SIZE, listBills } from './api'
import { BillRow } from './BillRow'
import { MONEY_EMPTY, MONEY_HELP, MONEY_LABELS, MONEY_VIEWS, readView, writeView, type MoneyView } from './moneyViews'
import { ToBillRow } from './ToBillRow'

/** Money: what to collect, what still needs a bill, and what has been paid. Owner and staff. */
export function MoneyPage() {
  usePageTitle('Money')
  const user = useSignedInUser()
  const [params, setParams] = useSearchParams()
  const view = readView(params)
  const [text, setText] = useState('')
  const q = useDebouncedValue(text.trim(), 300)
  const searching = view !== 'bill'

  const overview = useQuery({ queryKey: ['overview'], queryFn: fetchOverview, staleTime: 30_000 })

  const bills = useInfiniteQuery({
    queryKey: ['bills', { status: view === 'paid' ? 'paid' : 'unpaid', q }],
    queryFn: ({ pageParam, signal }) => listBills({ status: view === 'paid' ? 'paid' : 'unpaid', q, offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === BILLS_PAGE_SIZE ? all.length * BILLS_PAGE_SIZE : undefined),
    enabled: searching,
    placeholderData: keepPreviousData,
  })
  const toBill = useInfiniteQuery({
    queryKey: ['jobs', 'to-bill'],
    queryFn: ({ pageParam, signal }) => listJobs({ status: 'completed', invoiced: false, offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === JOBS_PAGE_SIZE ? all.length * JOBS_PAGE_SIZE : undefined),
    enabled: !searching,
    placeholderData: keepPreviousData,
  })
  const active = searching ? bills : toBill
  const rows = active.data?.pages.flat() ?? []

  const counts: Partial<Record<MoneyView, number>> = overview.data ? { collect: overview.data.unpaid_invoices, bill: overview.data.completed_not_invoiced } : {}
  const summary = overview.data ? (overview.data.unpaid_invoices > 0 ? `${formatRupees(overview.data.unpaid_total)} still to collect` : 'Nothing to collect right now.') : null

  return (
    <>
      <PageHeader
        title="Money"
        description={summary ?? undefined}
        action={
          user.role === 'owner' ? (
            <Button asChild variant="outline" size="lg">
              <Link to="/money/payouts">
                <Users aria-hidden />
                Technician pay
              </Link>
            </Button>
          ) : undefined
        }
      />

      <div role="group" aria-label="Show" className="mb-3 flex flex-wrap gap-2">
        {MONEY_VIEWS.map((option) => (
          <Button key={option} type="button" variant={view === option ? 'default' : 'outline'} aria-pressed={view === option} onClick={() => setParams(writeView(option), { replace: true })}>
            {MONEY_LABELS[option]}
            {counts[option] !== undefined ? ` (${counts[option]})` : ''}
          </Button>
        ))}
      </div>
      <p className="mb-4 text-base text-muted-foreground">{MONEY_HELP[view]}</p>

      {searching ? (
        <div className="mb-4 flex max-w-xl flex-col gap-2">
          <Label htmlFor="find-bill">Search by bill number or customer</Label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="find-bill" type="search" value={text} maxLength={100} autoComplete="off" onChange={(event) => setText(event.target.value)} className="pr-11 pl-9" />
            {text ? (
              <button type="button" aria-label="Clear the search" onClick={() => setText('')} className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
                <X aria-hidden className="size-4" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {active.isPending || (active.isPlaceholderData && rows.length === 0) ? ( // also while the list on screen is an empty one from before: it must not be read as "nothing here"
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      ) : active.isError && rows.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{active.error.message}</p>
          <Button onClick={() => void active.refetch()}>Try again</Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-base">{searching && q ? 'No bills match that search.' : MONEY_EMPTY[view]}</p>
      ) : (
        <div aria-busy={active.isPlaceholderData}>
          <p role="status" className="sr-only">
            {rows.length} {rows.length === 1 ? 'item' : 'items'} shown
          </p>
          {active.isPlaceholderData ? <p className="mb-3 text-base text-muted-foreground">Updating…</p> : null}
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {searching
              ? (bills.data?.pages.flat() ?? []).map((bill) => <BillRow key={bill.id} bill={bill} />)
              : (toBill.data?.pages.flat() ?? []).map((job) => <ToBillRow key={job.id} job={job} />)}
          </ul>
          {active.isFetchNextPageError ? (
            <p role="alert" className="mt-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
              {active.error?.message}
            </p>
          ) : null}
          {active.hasNextPage ? (
            <Button variant="outline" size="lg" className="mt-4 w-full sm:w-auto" disabled={active.isFetchingNextPage} onClick={() => void active.fetchNextPage()}>
              {active.isFetchingNextPage ? 'Loading…' : 'Show more'}
            </Button>
          ) : null}
        </div>
      )}
    </>
  )
}
