import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, FileText, Phone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { showArea } from '@/features/quote/quoteInput'
import { formatMomentDate, formatRupees, formatShortDate } from '@/lib/format'
import { parseId } from '@/lib/ids'
import { telHref } from '@/lib/phone'
import { usePageTitle } from '@/lib/usePageTitle'

import { getBill, printableBillHref } from './api'
import { PaymentPanel } from './PaymentPanel'

function NotFound() {
  return (
    <>
      <PageHeader title="Bill not found" />
      <p className="mb-4 text-base">We could not find that bill.</p>
      <Button asChild variant="outline" size="lg">
        <Link to="/jobs">Back to jobs</Link>
      </Button>
    </>
  )
}

/** One bill: what is owed, who owes it, the work, taking the payment, and the printable page for the customer. */
export function BillPage() {
  const id = parseId(useParams().id)
  const user = useSignedInUser()
  const location = useLocation()
  const navigate = useNavigate()
  const [message, setMessage] = useState<string | null>(null)
  const query = useQuery({ queryKey: ['bill', id], queryFn: ({ signal }) => getBill(id as number, signal), enabled: id !== null, staleTime: 15_000 })
  const bill = query.data
  usePageTitle(bill ? `Bill ${bill.invoice_number}` : 'Bill')

  // "Bill made." arrives once, from the page that made it; take it out of the history so a reload does not repeat it.
  const arrivedMade = Boolean((location.state as { made?: boolean } | null)?.made)
  const [made] = useState(arrivedMade)
  useEffect(() => {
    if (arrivedMade) navigate(location.pathname, { replace: true, state: null })
  }, [arrivedMade, location.pathname, navigate])

  if (id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)) return <NotFound />
  if (query.isError && !bill) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    )
  }
  if (!bill) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        Loading the bill…
      </p>
    )
  }

  const paid = bill.status === 'paid'
  const phone = telHref(bill.customer.phone)
  return (
    <>
      <Link to={`/jobs/${bill.job_id}`} className="mb-4 inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        The job
      </Link>
      <PageHeader title={bill.invoice_number} description={`Made on ${formatMomentDate(bill.issued_at)}`} action={<Badge tone={paid ? 'success' : 'warning'}>{paid ? 'Paid' : 'Not paid yet'}</Badge>} />

      <div className="flex max-w-2xl flex-col gap-4">
        {message ? (
          <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            {message}
          </p>
        ) : made ? (
          <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            Bill {bill.invoice_number} made.
          </p>
        ) : null}

        <p className="flex items-baseline justify-between gap-3 rounded-xl border p-4">
          <span className="text-lg font-semibold">{paid ? 'Collected' : 'To collect'}</span>
          <span className="text-3xl font-semibold tabular-nums">{formatRupees(bill.amount)}</span>
        </p>

        <section aria-labelledby="payment" className="rounded-xl border p-4">
          <h2 id="payment" className="mb-3 text-lg font-semibold">
            Payment
          </h2>
          <PaymentPanel bill={bill} isOwner={user.role === 'owner'} onChanged={setMessage} />
        </section>

        <section aria-labelledby="customer" className="rounded-xl border p-4">
          <h2 id="customer" className="mb-2 text-lg font-semibold">
            Customer
          </h2>
          <p className="text-base break-words">
            <Link to={`/customers/${bill.customer.id}`} className="inline-flex min-h-11 max-w-full items-center font-semibold text-primary underline-offset-4 hover:underline">
              <span className="min-w-0 break-words">{bill.customer.name}</span>
            </Link>
          </p>
          {[bill.customer.address, bill.customer.area].filter(Boolean).length > 0 ? <p className="text-base break-words">{[bill.customer.address, bill.customer.area].filter(Boolean).join(', ')}</p> : null}
          {phone ? (
            <a href={phone} aria-label={`Call ${bill.customer.name} on ${bill.customer.phone}`} className="inline-flex min-h-11 items-center gap-2 text-base font-medium text-primary underline-offset-4 hover:underline">
              <Phone aria-hidden className="size-4" />
              {bill.customer.phone}
            </a>
          ) : null}
        </section>

        <section aria-labelledby="services" className="rounded-xl border p-4">
          <h2 id="services" className="mb-3 text-lg font-semibold">
            The work
          </h2>
          <ul className="mb-4 flex flex-col gap-3">
            {bill.items.map((item, index) => (
              <li key={`${item.service_id}-${index}`} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-base font-medium break-words">{item.service_name}</span>
                  <span className="block text-base text-muted-foreground">
                    {showArea(item.area_sqft)} sq ft × {formatRupees(item.rate_per_sqft)}
                    {item.warranty_ends_on ? ` · warranty until ${formatShortDate(item.warranty_ends_on)}` : item.warranty_months === 0 ? ' · no warranty' : ''}
                  </span>
                </span>
                <span className="shrink-0 text-base font-medium tabular-nums">{formatRupees(item.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-baseline justify-between gap-3 border-t pt-3">
            <span className="text-lg font-semibold">Total</span>
            <span className="text-xl font-semibold tabular-nums">{formatRupees(bill.amount)}</span>
          </p>
        </section>

        <section aria-labelledby="print" className="rounded-xl border p-4">
          <h2 id="print" className="mb-2 text-lg font-semibold">
            Printable bill
          </h2>
          <p className="mb-3 text-base">A clean page for the customer, with your details, the work, the total, whether it is paid and the warranty. It never shows the technician or their pay.</p>
          <Button asChild size="lg" className="w-full sm:w-auto">
            <a href={printableBillHref(bill.id)} target="_blank" rel="noopener noreferrer">
              <FileText aria-hidden />
              Open the printable bill
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </Button>
          <p className="mt-3 text-base text-muted-foreground">To print it or save it as a PDF, use your browser&apos;s Print or Share option on that page.</p>
        </section>
      </div>
    </>
  )
}
