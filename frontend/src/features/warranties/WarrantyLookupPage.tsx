import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { usePageTitle } from '@/lib/usePageTitle'

import { searchWarranties, WARRANTIES_PAGE_SIZE } from './api'
import { VIEW_EMPTY, VIEW_HELP, VIEW_LABELS, VIEW_STATUS, WARRANTY_VIEWS, MAX_SEARCH, readSearch, readView, writeParams } from './views'
import { WarrantyCard } from './WarrantyCard'

/** "Is this house under warranty?" (owner and staff): type a name, area or phone, and see every warranty with the days left. */
export function WarrantyLookupPage() {
  usePageTitle('Warranty lookup')
  const [params, setParams] = useSearchParams()
  const view = readView(params)
  const [text, setText] = useState(() => readSearch(params))
  const q = useDebouncedValue(text.trim(), 300)

  // Keep the address in step with the view and the search, so a refresh or a shared link shows the same thing.
  useEffect(() => {
    const wanted = writeParams(view, q).toString()
    if (params.toString() !== wanted) setParams(writeParams(view, q), { replace: true })
  }, [q, view, params, setParams])

  const list = useInfiniteQuery({
    queryKey: ['warranties', { q, view }],
    queryFn: ({ pageParam, signal }) => searchWarranties({ q, status: VIEW_STATUS[view], offset: pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === WARRANTIES_PAGE_SIZE ? all.length * WARRANTIES_PAGE_SIZE : undefined),
    placeholderData: keepPreviousData, // the last results stay while a new search loads, so the list does not flash
  })
  const rows = list.data?.pages.flat() ?? []
  const searching = q !== ''

  return (
    <>
      <PageHeader title="Warranty lookup" description="Did we treat this house, and is it still covered?" />

      <div className="relative mb-4 max-w-xl">
        <Label htmlFor="warranty-search" className="sr-only">
          Search warranties
        </Label>
        <Search aria-hidden className="pointer-events-none absolute top-3.5 left-3 size-5 text-muted-foreground" />
        <Input
          id="warranty-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={MAX_SEARCH}
          placeholder="Name, area, address or phone"
          className="pr-12 pl-10 [&::-webkit-search-cancel-button]:appearance-none"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {text ? (
          <Button type="button" variant="ghost" size="icon" className="absolute top-0 right-0" aria-label="Clear search" onClick={() => setText('')}>
            <X aria-hidden />
          </Button>
        ) : null}
      </div>
      <p className="mb-3 max-w-xl text-base text-muted-foreground">The last 4 digits of a phone number are enough.</p>

      <div role="group" aria-label="Show" className="mb-3 flex flex-wrap gap-2">
        {WARRANTY_VIEWS.map((option) => (
          <Button key={option} type="button" variant={view === option ? 'default' : 'outline'} aria-pressed={view === option} onClick={() => setParams(writeParams(option, q), { replace: true })}>
            {VIEW_LABELS[option]}
          </Button>
        ))}
      </div>
      <p className="mb-4 text-base text-muted-foreground">{VIEW_HELP[view]}</p>

      {list.isPending || (list.isPlaceholderData && rows.length === 0) ? (
        // Also while the list on screen is an empty one from another search or view: it must not be read as "nothing here".
        <p role="status" className="text-base text-muted-foreground">
          Loading…
        </p>
      ) : list.isError && rows.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{list.error.message}</p>
          <Button onClick={() => void list.refetch()}>Try again</Button>
        </div>
      ) : rows.length === 0 ? (
        searching ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
            <p className="text-base break-words">
              No {view === 'all' ? '' : `${VIEW_LABELS[view].toLowerCase()} `}warranties found for &ldquo;{q}&rdquo;.
            </p>
            <p className="text-base text-muted-foreground">
              Check the spelling, or try fewer letters. A warranty only exists once a job is finished, so a customer with no finished job has none.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setText('')}>
                Clear the search
              </Button>
              <Button asChild variant="outline">
                <Link to={`/customers?q=${encodeURIComponent(q)}`}>Look in the customers</Link>
              </Button>
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-base">{VIEW_EMPTY[view]}</p>
        )
      ) : (
        <div aria-busy={list.isPlaceholderData}>
          <p role="status" className="sr-only">
            {rows.length} {rows.length === 1 ? 'warranty' : 'warranties'} shown
          </p>
          {list.isPlaceholderData ? <p className="mb-3 text-base text-muted-foreground">Searching…</p> : null}
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {rows.map((warranty) => (
              <WarrantyCard key={`${warranty.job_id}-${warranty.service_name}`} warranty={warranty} />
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
