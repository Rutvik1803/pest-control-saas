import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { listTeam } from '@/features/team/api'
import { formatDateTime } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { describeEntry, ACTION_GROUPS } from './actions'
import { AUDIT_PAGE_SIZE, listAudit, type AuditEntry } from './api'
import { hasFilters, NO_FILTERS, rangeProblem, readFilters, writeFilters } from './filters'

function EntryCard({ entry }: { entry: AuditEntry }) {
  const { sentence, link } = describeEntry(entry)
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-xl border p-4">
      <p className="text-base font-medium break-words">{sentence}</p>
      <p className="text-base break-words text-muted-foreground">
        {formatDateTime(entry.created_at)}
        {entry.ip ? ` · from ${entry.ip}` : ''}
      </p>
      {link ? (
        <Link to={link.to} className="inline-flex min-h-11 items-center self-start text-base font-medium text-primary underline underline-offset-4">
          {link.label}
        </Link>
      ) : null}
    </li>
  )
}

/** Who did what, and when (owner only). Read only: nothing here can change or remove an entry. */
export function ActivityPage() {
  usePageTitle('Activity log')
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const problem = rangeProblem(filters.dateFrom, filters.dateTo)
  // Keep the address in step with what is really being asked for: anything odd that was in it is dropped.
  useEffect(() => {
    const wanted = writeFilters(filters).toString()
    if (params.toString() !== wanted) setParams(writeFilters(filters), { replace: true })
  }, [params]) // eslint-disable-line react-hooks/exhaustive-deps -- filters are read from params
  const change = (next: Partial<typeof filters>) => setParams(writeFilters({ ...filters, ...next }), { replace: true })

  const team = useQuery({ queryKey: ['team'], queryFn: ({ signal }) => listTeam(signal), staleTime: 15_000 })
  const list = useInfiniteQuery({
    queryKey: ['audit', filters],
    queryFn: ({ pageParam, signal }) => listAudit({ ...filters, offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === AUDIT_PAGE_SIZE ? all.length * AUDIT_PAGE_SIZE : undefined),
    placeholderData: keepPreviousData,
    enabled: problem === null,
  })
  const rows = list.data?.pages.flat() ?? []
  const people = team.data ?? []
  const unlisted = filters.userId !== null && !people.some((p) => p.id === filters.userId)

  return (
    <>
      <PageHeader
        title="Activity log"
        description="Who did what, and when. Newest first. Nothing here can be changed."
        action={
          <Button variant="outline" size="lg" disabled={list.isFetching || problem !== null} onClick={() => void list.refetch()}>
            {list.isFetching && !list.isFetchingNextPage ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      />

      <div className="mb-4 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="audit-action">What was done</Label>
          <Select id="audit-action" value={filters.action} onChange={(event) => change({ action: event.target.value })}>
            <option value="">Everything</option>
            {ACTION_GROUPS.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.actions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="audit-user">Who did it</Label>
          <Select id="audit-user" value={filters.userId === null ? '' : String(filters.userId)} onChange={(event) => change({ userId: event.target.value === '' ? null : Number(event.target.value) })}>
            <option value="">Anyone</option>
            {unlisted ? <option value={String(filters.userId)}>Person {filters.userId}</option> : null}
            {people.map((person) => (
              <option key={person.id} value={String(person.id)}>
                {person.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="audit-from">From day</Label>
          <Input id="audit-from" type="date" value={filters.dateFrom} onChange={(event) => change({ dateFrom: event.target.value })} aria-describedby={problem ? 'audit-range' : undefined} aria-invalid={problem ? true : undefined} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="audit-to">To day</Label>
          <Input id="audit-to" type="date" value={filters.dateTo} onChange={(event) => change({ dateTo: event.target.value })} aria-describedby={problem ? 'audit-range' : undefined} aria-invalid={problem ? true : undefined} />
        </div>
        {hasFilters(filters) ? (
          <Button variant="outline" size="lg" className="self-start sm:col-span-2" onClick={() => setParams(writeFilters(NO_FILTERS), { replace: true })}>
            Clear the filters
          </Button>
        ) : null}
      </div>
      <p className="mb-4 max-w-3xl text-base text-muted-foreground">Times are shown in this device&rsquo;s own time.</p>

      {problem ? (
        <p id="audit-range" role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {problem}
        </p>
      ) : list.isPending || (list.isPlaceholderData && rows.length === 0) ? (
        // Also while the list on screen is an empty one from other filters: it must not be read as "nothing happened".
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      ) : list.isError && rows.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{list.error.message}</p>
          <Button onClick={() => void list.refetch()}>Try again</Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
          <p className="text-base">{hasFilters(filters) ? 'Nothing matches these filters.' : 'Nothing has been recorded yet.'}</p>
          {hasFilters(filters) ? (
            <Button variant="outline" onClick={() => setParams(writeFilters(NO_FILTERS), { replace: true })}>
              Clear the filters
            </Button>
          ) : null}
        </div>
      ) : (
        <div aria-busy={list.isPlaceholderData}>
          <p role="status" className="sr-only">
            {rows.length} {rows.length === 1 ? 'entry' : 'entries'} shown
          </p>
          {list.isPlaceholderData ? <p className="mb-3 text-base text-muted-foreground">Updating…</p> : null}
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {rows.map((entry) => (
              <EntryCard key={entry.id} entry={entry} />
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
