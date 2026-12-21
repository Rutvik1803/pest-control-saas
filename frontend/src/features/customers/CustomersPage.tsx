import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { Phone, Plus, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { telHref } from '@/lib/phone'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { usePageTitle } from '@/lib/usePageTitle'

import { listCustomers, PAGE_SIZE, type Customer } from './api'

function CustomerRow({ customer }: { customer: Customer }) {
  const href = telHref(customer.phone)
  const place = [customer.area, customer.address].filter(Boolean).join(' · ')
  return (
    <li className="relative rounded-xl border p-4 transition-colors hover:bg-accent/50">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-lg font-semibold break-words">
          {/* The whole card is the tap area for this link; the call link below sits above it so it still works. */}
          <Link to={`/customers/${customer.id}`} className="after:absolute after:inset-0 after:rounded-xl">
            {customer.name}
          </Link>
        </p>
        {customer.whatsapp_opt_out ? (
          <span className="shrink-0 rounded-full bg-warning-soft px-2.5 py-1 text-sm font-medium text-warning">No WhatsApp</span>
        ) : null}
      </div>
      {href ? (
        <a href={href} aria-label={`Call ${customer.name} on ${customer.phone}`} className="relative z-10 mt-1 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
          <Phone aria-hidden className="size-4" />
          {customer.phone}
        </a>
      ) : customer.phone ? (
        <p className="mt-1 text-base">{customer.phone}</p>
      ) : null}
      {place ? <p className="line-clamp-2 text-base break-words text-muted-foreground">{place}</p> : null}
    </li>
  )
}

function Skeleton() {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        Loading customers…
      </p>
      <div aria-hidden className="flex flex-col gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    </div>
  )
}

export function CustomersPage() {
  usePageTitle('Customers')
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  // "Customer added" arrives once, from the add form. Keep it on screen, then clear it from the history entry so a
  // refresh does not show it again.
  const [added] = useState<string | null>(() => (location.state as { added?: string } | null)?.added ?? null)
  useEffect(() => {
    if (added) navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const [text, setText] = useState(() => (searchParams.get('q') ?? '').slice(0, 100))
  const q = useDebouncedValue(text.trim(), 300)

  // Keep the address in step with the search so a refresh keeps it. (It is not read back after the first load.)
  useEffect(() => {
    if ((searchParams.get('q') ?? '') !== q) setSearchParams(q ? { q } : {}, { replace: true })
  }, [q, searchParams, setSearchParams])

  const query = useInfiniteQuery({
    queryKey: ['customers', { q }],
    queryFn: ({ pageParam, signal }) => listCustomers({ q, offset: pageParam, signal }),
    initialPageParam: 0,
    // A full page means there may be more; a short one is the end.
    getNextPageParam: (last, all) => (last.length === PAGE_SIZE ? all.length * PAGE_SIZE : undefined),
    placeholderData: keepPreviousData, // keep showing the last results while a new search loads, so the list does not flash
  })
  const customers = query.data?.pages.flat() ?? []
  const searching = text.trim() !== '' || q !== ''

  const addButton = (
    <Button asChild size="lg">
      <Link to="/customers/new">
        <Plus aria-hidden />
        Add customer
      </Link>
    </Button>
  )

  return (
    <>
      <PageHeader title="Customers" action={addButton} />

      {added ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Added {added}.
        </p>
      ) : null}

      <div className="relative mb-4 max-w-xl">
        <Label htmlFor="customer-search" className="sr-only">
          Search customers
        </Label>
        <Search aria-hidden className="pointer-events-none absolute top-3.5 left-3 size-5 text-muted-foreground" />
        <Input
          id="customer-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={100}
          placeholder="Search by name, area or phone"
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

      {query.isPending ? (
        <Skeleton />
      ) : query.isError && customers.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : customers.length === 0 ? (
        searching ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
            <p className="text-base">No customers match &ldquo;{q || text.trim()}&rdquo;.</p>
            <Button variant="outline" onClick={() => setText('')}>
              Show all customers
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
            <p className="text-base">No customers yet. Add your first one to get started.</p>
            {addButton}
          </div>
        )
      ) : (
        <div aria-busy={query.isPlaceholderData}>
          <p role="status" className="sr-only">
            {customers.length} {customers.length === 1 ? 'customer' : 'customers'} shown
          </p>
          {query.isPlaceholderData ? <p className="mb-3 text-base text-muted-foreground">Searching…</p> : null}
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {customers.map((customer) => (
              <CustomerRow key={customer.id} customer={customer} />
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
