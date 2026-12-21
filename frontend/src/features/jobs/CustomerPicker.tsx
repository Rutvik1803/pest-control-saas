import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { listCustomers, type Customer } from '@/features/customers/api'
import { isErased } from '@/features/customers/erased'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { useState } from 'react'

type Props = { value: Customer | null; onChange: (customer: Customer | null) => void; error?: string | undefined }

const MIN_LENGTH = 2
const SHOWN = 8

/** Find a customer by name, area or part of a phone number, then tap them. A chosen customer can be changed. */
export function CustomerPicker({ value, onChange, error }: Props) {
  const [text, setText] = useState('')
  const q = useDebouncedValue(text.trim(), 300)
  const searching = q.length >= MIN_LENGTH
  const results = useQuery({
    queryKey: ['customers', 'pick', q],
    queryFn: ({ signal }) => listCustomers({ q, offset: 0, limit: SHOWN, signal }),
    enabled: searching,
    staleTime: 15_000,
  })
  const found = (results.data ?? []).filter((c) => !isErased(c)) // an erased customer cannot be given a job

  if (value) {
    return (
      <section aria-labelledby="customer-heading" className="rounded-xl border p-4">
        <h2 id="customer-heading" className="mb-1 text-base text-muted-foreground">
          Customer
        </h2>
        <p className="text-lg font-semibold break-words">{value.name}</p>
        <p className="text-base break-words text-muted-foreground">{[value.phone, value.area].filter(Boolean).join(' · ')}</p>
        {error ? (
          <p role="alert" className="mt-3 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="button" variant="outline" className="mt-3" onClick={() => onChange(null)}>
          Change customer
        </Button>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="customer-search">
        Find the customer
      </Label>
      <Input
        id="customer-search"
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        maxLength={100}
        placeholder="Name, area or phone"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'customer-error' : undefined}
        className="[&::-webkit-search-cancel-button]:appearance-none"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {error ? (
        <p id="customer-error" className="text-base text-destructive">
          {error}
        </p>
      ) : null}
      {!searching ? (
        <p className="text-base text-muted-foreground">Type at least {MIN_LENGTH} letters, or the last 4 digits of the phone.</p>
      ) : results.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Searching…
        </p>
      ) : results.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-lg bg-destructive-soft p-3">
          <p className="text-base font-medium text-destructive">{results.error.message}</p>
          <Button variant="outline" onClick={() => void results.refetch()}>
            Try again
          </Button>
        </div>
      ) : found.length === 0 ? (
        <p className="text-base">
          No customer matches &ldquo;{q}&rdquo;.{' '}
          <Link to="/customers/new" className="font-medium text-primary underline underline-offset-4">
            Add a new customer
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {found.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                className="flex min-h-14 w-full flex-col items-start justify-center rounded-xl border px-4 py-2 text-left hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => onChange(customer)}
              >
                <span className="text-base font-semibold break-words">{customer.name}</span>
                <span className="text-base break-words text-muted-foreground">{[customer.phone, customer.area].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
