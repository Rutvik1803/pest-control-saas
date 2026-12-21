import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { count, formatLongDate } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { listMyJobs } from './api'
import { inDayOrder } from './order'
import { VisitCard } from './VisitCard'

/** A technician's day: the visits to do first, then the finished ones. Read-only for now; finishing a visit comes next. */
export function TodayPage() {
  usePageTitle('Today')
  const query = useQuery({ queryKey: ['my-jobs'], queryFn: ({ signal }) => listMyJobs(signal), staleTime: 30_000 })
  const { todo, done } = inDayOrder(query.data ?? [])
  // Every visit in the answer is for today, as the business counts it: the date to show comes from the visits themselves.
  const day = [...todo, ...done].find((job) => job.scheduled_date)?.scheduled_date ?? null

  const refresh = (
    <Button variant="outline" size="icon-lg" aria-label="Refresh" disabled={query.isFetching} onClick={() => void query.refetch()}>
      <RefreshCw aria-hidden className={cn(query.isFetching && !query.isPending && 'animate-spin')} />
    </Button>
  )

  if (!query.data) {
    return (
      <>
        <PageHeader title="Today" action={refresh} />
        {query.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
            <p className="text-base font-medium text-destructive">{query.error.message}</p>
            <Button onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="text-base text-muted-foreground">
            Loading your visits…
          </p>
        )}
      </>
    )
  }

  const summary =
    todo.length === 0 && done.length === 0
      ? null
      : todo.length === 0
        ? `All done: ${count(done.length, 'visit')} finished.`
        : `${count(todo.length, 'visit')} to do${done.length > 0 ? `, ${done.length} done` : ''}.`

  return (
    <>
      <PageHeader title="Today" description={day ? formatLongDate(day) : undefined} action={refresh} />
      {query.isError ? (
        <p role="alert" className="mb-4 rounded-lg bg-warning-soft p-3 text-base font-medium text-warning">
          Could not refresh. This is the last list we have.
        </p>
      ) : null}
      {summary ? (
        <p role="status" className="mb-4 text-lg font-medium">
          {summary}
        </p>
      ) : (
        <p className="rounded-xl border border-dashed p-6 text-base">No visits for you today.</p>
      )}
      {todo.length + done.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {[...todo, ...done].map((job) => (
            <VisitCard key={job.id} job={job} />
          ))}
        </ul>
      ) : null}
    </>
  )
}
