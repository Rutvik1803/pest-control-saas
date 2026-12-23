import { ArrowLeft, Briefcase, Pencil, Phone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useSession } from '@/features/auth/sessionContext'
import { count } from '@/lib/format'
import { telHref } from '@/lib/phone'
import { usePageTitle } from '@/lib/usePageTitle'

import { parseCustomerId, type Customer, type Erasure } from './api'
import { CustomerNotFound } from './CustomerNotFound'
import { ERASED_MESSAGE, isErased } from './erased'
import { VisitsSection, WarrantiesSection } from './CustomerHistory'
import { PrivacySection } from './PrivacySection'
import { useCustomer } from './useCustomer'
import { WhatsAppControl } from './WhatsAppControl'

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-base text-muted-foreground">{label}</dt>
      <dd className="text-base break-words whitespace-pre-wrap">{children}</dd>
    </div>
  )
}

function Details({ customer }: { customer: Customer }) {
  const href = telHref(customer.phone)
  return (
    <section aria-labelledby="details-heading" className="rounded-xl border p-4">
      <h2 id="details-heading" className="sr-only">
        Details
      </h2>
      <dl className="flex flex-col gap-3">
        <Detail label="Phone">
          {href ? (
            <a href={href} aria-label={`Call ${customer.name} on ${customer.phone}`} className="inline-flex min-h-11 items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">
              <Phone aria-hidden className="size-4" />
              {customer.phone}
            </a>
          ) : (
            customer.phone || '—'
          )}
        </Detail>
        <Detail label="Area">{customer.area ?? '—'}</Detail>
        <Detail label="Address">{customer.address ?? '—'}</Detail>
        <Detail label="Private notes (only the office sees these)">{customer.notes ?? '—'}</Detail>
      </dl>
    </section>
  )
}

export function CustomerPage() {
  const { id: rawId } = useParams()
  const id = parseCustomerId(rawId)
  const location = useLocation()
  const navigate = useNavigate()
  const query = useCustomer(id)
  const customer = query.data
  const erased = customer ? isErased(customer) : false
  const { state } = useSession()
  const isOwner = state.status === 'signedIn' && state.user.role === 'owner'
  // Kept here, not in the section: once the customer is erased the section goes away, and the notice must stay.
  const [erasure, setErasure] = useState<Erasure | null>(null)
  usePageTitle(customer?.name ?? 'Customer')

  // "Saved" arrives once, from the edit page. Keep it on screen, then clear it from the history entry.
  const [saved] = useState(() => Boolean((location.state as { saved?: boolean } | null)?.saved))
  useEffect(() => {
    if (saved) navigate(location.pathname, { replace: true, state: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const notFound = id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)
  if (notFound) return <CustomerNotFound />

  const back = (
    <Button asChild variant="ghost" className="-ml-3 mb-2">
      <Link to="/customers">
        <ArrowLeft aria-hidden />
        Customers
      </Link>
    </Button>
  )

  if (!customer) {
    return (
      <>
        {back}
        {query.isError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
            <p className="text-base font-medium text-destructive">{query.error.message}</p>
            <Button onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="text-base text-muted-foreground">
            Loading customer…
          </p>
        )}
      </>
    )
  }

  return (
    <>
      {back}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{customer.name}</h1>
        {erased ? null : (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="lg">
              <Link to={`/jobs/new?customer=${customer.id}`}>
                <Briefcase aria-hidden />
                New job
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to={`/customers/${customer.id}/edit`}>
                <Pencil aria-hidden />
                Edit
              </Link>
            </Button>
          </div>
        )}
      </div>

      {erased ? (
        <p role="note" className="mb-4 rounded-lg bg-muted p-3 text-base">
          {ERASED_MESSAGE}
        </p>
      ) : null}

      {erasure ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Erased for good. {count(erasure.jobs_cleared, 'job')} cleared, {count(erasure.photos_deleted, 'photo')} deleted.
        </p>
      ) : null}

      {saved ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Saved.
        </p>
      ) : null}

      <div className="flex max-w-2xl flex-col gap-6">
        <Details customer={customer} />
        {erased ? null : <WhatsAppControl customer={customer} />}
        <WarrantiesSection customerId={customer.id} />
        <VisitsSection customerId={customer.id} />
        {isOwner && !erased ? <PrivacySection customer={customer} onErased={setErasure} /> : null}
      </div>
    </>
  )
}
