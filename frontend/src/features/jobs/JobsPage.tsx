import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useBusinessTodayQuery } from '@/features/overview/useToday'
import { listTechnicians } from '@/features/team/api'
import { usePageTitle } from '@/lib/usePageTitle'
import { Link } from 'react-router'

import { JOBS_PAGE_SIZE, listJobs } from './api'
import { JobRow } from './JobRow'
import { EMPTY_TEXT, filtersFor, readChoice, VIEW_HELP, VIEW_LABELS, VIEWS, writeChoice, type Choice, type View } from './jobViews'

export function JobsPage() {
  usePageTitle('Jobs')
  const [params, setParams] = useSearchParams()
  const choice = readChoice(params)
  const todayQuery = useBusinessTodayQuery()
  const technicians = useQuery({ queryKey: ['technicians'], queryFn: ({ signal }) => listTechnicians(signal), staleTime: 60_000 })

  const filters = filtersFor(choice, todayQuery.data)
  const query = useInfiniteQuery({
    queryKey: ['jobs', filters],
    queryFn: ({ pageParam, signal }) => listJobs({ ...(filters ?? {}), offset: pageParam, signal }),
    initialPageParam: 0,
    // A full page means there may be more; a short one is the end.
    getNextPageParam: (last, all) => (last.length === JOBS_PAGE_SIZE ? all.length * JOBS_PAGE_SIZE : undefined),
    enabled: filters !== null,
    placeholderData: keepPreviousData, // keep the last list on screen (and say so) while the next one loads
  })
  const jobs = query.data?.pages.flat() ?? []

  const change = (next: Partial<Choice>) => setParams(writeChoice({ ...choice, ...next }), { replace: true })
  const needsToday = choice.view !== 'quotes' && choice.view !== 'day'
  const waitingForToday = needsToday && todayQuery.data === undefined

  return (
    <>
      <PageHeader
        title="Jobs"
        action={
          <Button asChild size="lg">
            <Link to="/jobs/new">
              <Plus aria-hidden />
              New job
            </Link>
          </Button>
        }
      />

      <div role="group" aria-label="Show" className="mb-3 flex flex-wrap gap-2">
        {VIEWS.map((view: View) => (
          <Button key={view} type="button" variant={choice.view === view ? 'default' : 'outline'} aria-pressed={choice.view === view} onClick={() => change({ view })}>
            {VIEW_LABELS[view]}
          </Button>
        ))}
      </div>
      <p className="mb-4 text-base text-muted-foreground">{VIEW_HELP[choice.view]}</p>

      <div className="mb-4 grid max-w-xl gap-3 sm:grid-cols-2">
        {choice.view === 'day' ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="day">Day</Label>
            <Input id="day" type="date" value={choice.date} onChange={(event) => change({ date: event.target.value })} />
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor="who">Technician</Label>
          <Select id="who" value={choice.technicianId === null ? '' : String(choice.technicianId)} onChange={(event) => change({ technicianId: event.target.value ? Number(event.target.value) : null })}>
            <option value="">All technicians</option>
            {(technicians.data ?? []).map((tech) => (
              <option key={tech.id} value={String(tech.id)}>
                {tech.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {waitingForToday && todayQuery.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{todayQuery.error.message}</p>
          <Button onClick={() => void todayQuery.refetch()}>Try again</Button>
        </div>
      ) : waitingForToday || (filters !== null && (query.isPending || (query.isPlaceholderData && jobs.length === 0))) ? (
        // Also while the last list on screen was an empty one for a different view: it must not be read as "nothing here".
        <p role="status" className="text-base text-muted-foreground">
          Loading jobs…
        </p>
      ) : filters === null ? (
        <p className="rounded-xl border border-dashed p-6 text-base text-muted-foreground">Choose a day to see its jobs.</p>
      ) : query.isError && jobs.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : jobs.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-base">{EMPTY_TEXT[choice.view]}</p>
      ) : (
        <div aria-busy={query.isPlaceholderData}>
          <p role="status" className="sr-only">
            {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'} shown
          </p>
          {query.isPlaceholderData ? <p className="mb-3 text-base text-muted-foreground">Updating…</p> : null}
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {jobs.map((job) => (
              <JobRow key={job.id} job={job} showDate={choice.view !== 'today' && choice.view !== 'tomorrow' && choice.view !== 'confirm'} />
            ))}
          </ul>
          {query.isFetchNextPageError ? (
            <p role="alert" className="mt-4 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
              {query.error?.message}
            </p>
          ) : null}
          {query.hasNextPage ? (
            <Button variant="outline" size="lg" className="mt-4 w-full sm:w-auto" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              {query.isFetchingNextPage ? 'Loading…' : 'Show more'}
            </Button>
          ) : null}
        </div>
      )}
    </>
  )
}
