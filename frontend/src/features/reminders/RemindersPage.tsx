import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { fetchOverview } from '@/features/overview/api'
import { count } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { listReminders, REMINDERS_PAGE_SIZE, reopenReminder } from './api'
import { ReminderCard, type Change } from './ReminderCard'
import { readView, REMINDER_VIEWS, VIEW_EMPTY, VIEW_FILTERS, VIEW_HELP, VIEW_LABELS, writeView } from './views'

/** WhatsApp reminders (owner and staff): what to send today, each with a button that opens WhatsApp with the message typed. */
export function RemindersPage() {
  usePageTitle('WhatsApp reminders')
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const view = readView(params)
  const [notice, setNotice] = useState<Change | null>(null)
  const [stale, setStale] = useState<string | null>(null)

  const overview = useQuery({ queryKey: ['overview'], queryFn: fetchOverview, staleTime: 30_000 })
  const list = useInfiniteQuery({
    queryKey: ['reminders', view],
    queryFn: ({ pageParam, signal }) => listReminders({ ...VIEW_FILTERS[view], offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === REMINDERS_PAGE_SIZE ? all.length * REMINDERS_PAGE_SIZE : undefined),
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.pages.flat() ?? []

  /** After any change: every list of reminders and Home's count are marked out of date. */
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['reminders'] })
    void queryClient.invalidateQueries({ queryKey: ['overview'] })
  }
  const undo = useMutation({
    mutationFn: (id: number) => reopenReminder(id),
    onSuccess: () => {
      setNotice({ message: 'Put back to send.', undoId: null })
      refresh()
    },
  })

  const due = overview.data?.reminders_due
  return (
    <>
      <PageHeader
        title="WhatsApp reminders"
        description={due === undefined ? undefined : due === 0 ? 'Nothing to send right now.' : `${count(due, 'message')} to send now`}
        action={
          <Button asChild variant="outline" size="lg">
            <Link to="/more/reminders/settings">Wording and timing</Link>
          </Button>
        }
      />

      <div role="group" aria-label="Show" className="mb-3 flex flex-wrap gap-2">
        {REMINDER_VIEWS.map((option) => (
          <Button key={option} type="button" variant={view === option ? 'default' : 'outline'} aria-pressed={view === option} onClick={() => { setNotice(null); setStale(null); setParams(writeView(option), { replace: true }) }}>
            {VIEW_LABELS[option]}
            {option === 'send' && due !== undefined ? ` (${due})` : ''}
          </Button>
        ))}
      </div>
      <p className="mb-4 text-base text-muted-foreground">{VIEW_HELP[view]}</p>

      {notice ? (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          <span>{notice.message}</span>
          {notice.link ? (
            <Link to={notice.link.to} className="inline-flex min-h-11 items-center underline underline-offset-4">
              {notice.link.label}
            </Link>
          ) : null}
          {notice.undoId !== null ? (
            <Button variant="outline" disabled={undo.isPending} onClick={() => undo.mutate(notice.undoId as number)}>
              {undo.isPending ? 'Saving…' : 'Undo'}
            </Button>
          ) : null}
        </div>
      ) : null}
      {stale ? (
        <p role="alert" className="mb-4 rounded-lg bg-warning-soft p-3 text-base font-medium text-warning">
          {stale}
        </p>
      ) : null}
      {undo.isError ? (
        <p role="alert" className="mb-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {undo.error.message}
        </p>
      ) : null}

      {list.isPending || (list.isPlaceholderData && rows.length === 0) ? (
        // Also while the list on screen is an empty one from another view: it must not be read as "nothing here".
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      ) : list.isError && rows.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{list.error.message}</p>
          <Button onClick={() => void list.refetch()}>Try again</Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-base">{VIEW_EMPTY[view]}</p>
      ) : (
        <div aria-busy={list.isPlaceholderData}>
          {list.isPlaceholderData ? <p className="mb-3 text-base text-muted-foreground">Updating…</p> : null}
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {rows.map((reminder) => (
              <ReminderCard key={reminder.id} reminder={reminder} onChanged={(change) => { setStale(null); setNotice(change); refresh() }} onStale={(message) => { setStale(message); setNotice(null); refresh() }} />
            ))}
          </ul>
          {list.isFetchNextPageError ? (
            <p role="alert" className="mt-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
              {list.error?.message}
            </p>
          ) : null}
          {list.hasNextPage ? (
            <Button variant="outline" size="lg" className="mt-4 w-full sm:w-auto" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
            </Button>
          ) : null}
        </div>
      )}
    </>
  )
}
