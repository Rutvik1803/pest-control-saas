import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { usePageTitle } from '@/lib/usePageTitle'

import { fetchOverview, type Overview } from './api'
import { count, formatLongDate, formatRupees } from '@/lib/format'

type Tone = 'danger' | 'warning' | 'info' | 'calm'

const CARD: Record<Tone, string> = {
  danger: 'border-destructive/30 bg-destructive-soft',
  warning: 'border-warning/30 bg-warning-soft',
  info: 'border-info/30 bg-info-soft',
  calm: 'bg-background',
}
const NUMBER: Record<Tone, string> = { danger: 'text-destructive', warning: 'text-warning', info: 'text-info', calm: 'text-foreground' }

/** One number you can tap. Its spoken name is the number and the words together, for example "3 overdue jobs". */
function StatLink({ to, number, label, hint, tone }: { to: string; number: ReactNode; label: string; hint?: string; tone: Tone }) {
  return (
    <Link to={to} className={cn('flex h-full min-h-20 flex-col justify-center gap-1 rounded-xl border p-4 transition-colors hover:brightness-95', CARD[tone])}>
      <span>
        <span className={cn('text-3xl font-semibold tabular-nums', NUMBER[tone])}>{number}</span>{' '}
        <span className="text-base font-medium">{label}</span>
      </span>
      {hint ? (
        <>
          {' '}
          <span className="text-base text-muted-foreground">{hint}</span>
        </>
      ) : null}
    </Link>
  )
}

/** What needs chasing, most urgent first. A line appears only when there is something to do. */
function attentionItems(o: Overview) {
  const unpaid = o.unpaid_invoices
  return [
    { show: o.overdue_jobs > 0, to: '/jobs?view=overdue', tone: 'danger' as const, number: o.overdue_jobs, label: o.overdue_jobs === 1 ? 'overdue job' : 'overdue jobs', hint: 'Still scheduled for an earlier day' },
    { show: o.unconfirmed_tomorrow > 0, to: '/jobs?view=confirm', tone: 'warning' as const, number: o.unconfirmed_tomorrow, label: o.unconfirmed_tomorrow === 1 ? 'visit tomorrow not confirmed' : 'visits tomorrow not confirmed', hint: 'Phone these customers' },
    { show: o.completed_not_invoiced > 0, to: '/money?view=bill', tone: 'warning' as const, number: o.completed_not_invoiced, label: o.completed_not_invoiced === 1 ? 'finished job without a bill' : 'finished jobs without a bill', hint: 'Make the bill so it can be paid' },
    { show: unpaid > 0, to: '/money', tone: 'warning' as const, number: unpaid, label: unpaid === 1 ? 'unpaid bill' : 'unpaid bills', hint: `${formatRupees(o.unpaid_total)} still to collect` },
    { show: o.reminders_due > 0, to: '/more/reminders', tone: 'info' as const, number: o.reminders_due, label: o.reminders_due === 1 ? 'WhatsApp reminder to send' : 'WhatsApp reminders to send', hint: 'Due today' },
    { show: o.warranties_expiring > 0, to: '/more/warranties?view=ending', tone: 'info' as const, number: o.warranties_expiring, label: o.warranties_expiring === 1 ? 'warranty ending soon' : 'warranties ending soon', hint: 'Within the next 30 days' },
  ].filter((item) => item.show)
}

function Loading() {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        Loading today&apos;s overview…
      </p>
      <div aria-hidden className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    </div>
  )
}

export function OverviewPage() {
  usePageTitle('Home')
  const query = useQuery({ queryKey: ['overview'], queryFn: fetchOverview, staleTime: 30_000 })
  const data = query.data

  const refresh = (
    <Button variant="outline" size="icon-lg" aria-label="Refresh" disabled={query.isFetching} onClick={() => void query.refetch()}>
      <RefreshCw aria-hidden className={cn(query.isFetching && !query.isPending && 'animate-spin')} />
    </Button>
  )

  if (!data) {
    return (
      <>
        <PageHeader title="Home" action={refresh} />
        {query.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
            <p className="text-base font-medium text-destructive">{query.error.message}</p>
            <Button onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : (
          <Loading />
        )}
      </>
    )
  }

  const attention = attentionItems(data)
  return (
    <>
      <PageHeader title="Home" description={formatLongDate(data.today)} action={refresh} />

      {query.isError ? (
        <p role="alert" className="mb-4 rounded-lg bg-warning-soft p-3 text-base font-medium text-warning">
          Could not refresh. These are the last numbers we have.
        </p>
      ) : null}

      <section aria-labelledby="coming-up" className="mb-8">
        <h2 id="coming-up" className="mb-3 text-lg font-semibold">
          Visits
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatLink to="/jobs" tone="calm" number={data.jobs_today} label={data.jobs_today === 1 ? 'visit today' : 'visits today'} hint="Scheduled and not finished" />
          <StatLink to="/jobs?view=tomorrow" tone="calm" number={data.jobs_tomorrow} label={data.jobs_tomorrow === 1 ? 'visit tomorrow' : 'visits tomorrow'} />
        </div>
      </section>

      <section aria-labelledby="attention" className="mb-8">
        <h2 id="attention" className="mb-3 text-lg font-semibold">
          Needs attention
        </h2>
        {attention.length === 0 ? (
          <p className="flex items-center gap-3 rounded-xl border bg-success-soft p-4 text-base font-medium text-success">
            <CheckCircle2 aria-hidden className="size-6 shrink-0" />
            Nothing needs chasing right now.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {attention.map((item) => (
              <li key={item.label}>
                <StatLink to={item.to} tone={item.tone} number={item.number} label={item.label} hint={item.hint} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Only the owner gets these two numbers back from the server; for staff they are null and nothing is drawn. */}
      {data.technicians_owed_total !== null && data.technicians_owed_jobs !== null ? (
        <section aria-labelledby="owed" className="mb-8">
          <h2 id="owed" className="mb-3 text-lg font-semibold">
            Technician pay
          </h2>
          <StatLink
            to="/money/payouts"
            tone="calm"
            number={formatRupees(data.technicians_owed_total)}
            label="owed to technicians"
            hint={data.technicians_owed_jobs === 0 ? 'Nothing waiting to be paid' : `For ${count(data.technicians_owed_jobs, 'finished job')}`}
          />
        </section>
      ) : null}
    </>
  )
}
