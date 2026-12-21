import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { listServices } from '@/features/prices/api'
import { formatRupees } from '@/lib/format'
import { useDebouncedValue } from '@/lib/useDebouncedValue'
import { usePageTitle } from '@/lib/usePageTitle'

import { calculateQuote, listTechnicians, type QuoteResult } from './api'
import { AREA_MESSAGES, areaProblem, buildQuoteRequest, MAX_LINES, showArea, type QuoteLineInput } from './quoteInput'

function Result({ quote, showPay, stale }: { quote: QuoteResult; showPay: boolean; stale: boolean }) {
  return (
    <section aria-labelledby="quote-heading" aria-busy={stale} className="rounded-xl border p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="quote-heading" className="text-lg font-semibold">
          Price
        </h2>
        {/* Out of date while the next price is worked out. Said in words, not by fading the text (faded text is hard to read). */}
        {stale ? <span className="text-base text-muted-foreground">Updating…</span> : null}
      </div>
      <ul className="mb-4 flex flex-col gap-3">
        {quote.lines.map((line, index) => (
          <li key={`${line.service_id}-${index}`} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-base font-medium break-words">{line.service_name}</span>
              <span className="block text-base text-muted-foreground">
                {showArea(line.area_sqft)} sq ft × {formatRupees(line.rate_per_sqft)} · {line.warranty_months === 0 ? 'no warranty' : `${line.warranty_months} months warranty`}
              </span>
            </span>
            <span className="shrink-0 text-base font-medium">{formatRupees(line.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="flex items-baseline justify-between gap-3 border-t pt-3">
        <span className="text-lg font-semibold">Total to tell the customer</span>
        <span className="text-3xl font-semibold tabular-nums">{formatRupees(quote.total)}</span>
      </p>
      {showPay && typeof quote.technician_cut === 'string' && typeof quote.owner_keeps === 'string' ? (
        <dl className="mt-3 flex flex-col gap-1 border-t pt-3 text-base">
          <div className="flex justify-between gap-3">
            <dt>Technician pay</dt>
            <dd className="font-medium tabular-nums">{formatRupees(quote.technician_cut)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>You keep</dt>
            <dd className="font-medium tabular-nums">{formatRupees(quote.owner_keeps)}</dd>
          </div>
        </dl>
      ) : null}
      <p className="mt-3 text-base text-muted-foreground">Nothing is saved. This is only a price.</p>
    </section>
  )
}

export function QuotePage() {
  usePageTitle('Quote calculator')
  const user = useSignedInUser()
  const isOwner = user.role === 'owner'
  const nextKey = useRef(2)
  const [lines, setLines] = useState<QuoteLineInput[]>([{ key: 1, serviceId: '', area: '' }])
  const [technicianId, setTechnicianId] = useState('')

  const services = useQuery({ queryKey: ['services', { includeInactive: false }], queryFn: ({ signal }) => listServices({ includeInactive: false, signal }), staleTime: 30_000 })
  const technicians = useQuery({ queryKey: ['technicians'], queryFn: ({ signal }) => listTechnicians(signal), enabled: isOwner, staleTime: 60_000 })

  const serviceIds = useMemo(() => new Set((services.data ?? []).map((s) => String(s.id))), [services.data])
  const request = useMemo(() => buildQuoteRequest(lines, serviceIds, isOwner ? technicianId : ''), [lines, serviceIds, technicianId, isOwner])
  const wanted = request ? JSON.stringify(request) : null
  const settled = useDebouncedValue(wanted, 400) // wait until typing pauses

  const quote = useQuery({
    queryKey: ['quote', settled],
    queryFn: ({ signal }) => calculateQuote(JSON.parse(settled as string), signal),
    enabled: settled !== null && wanted !== null,
    placeholderData: keepPreviousData, // keep the last price on screen (dimmed) while the next one is worked out
    staleTime: 0,
  })

  function change(key: number, patch: Partial<QuoteLineInput>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  // A price is "current" only if it was worked out for exactly what is on screen now.
  const showing = wanted !== null && quote.data
  const stale = Boolean(showing) && (settled !== wanted || quote.isPlaceholderData || quote.isFetching)

  return (
    <>
      <PageHeader title="Quote calculator" description="Choose the service, type the square feet, and see the price." />

      {services.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Loading the price list…
        </p>
      ) : services.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{services.error.message}</p>
          <Button onClick={() => void services.refetch()}>Try again</Button>
        </div>
      ) : services.data.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
          <p className="text-base">The price list is empty, so there is nothing to quote yet.</p>
          <Button asChild variant="outline" size="lg">
            <Link to={isOwner ? '/prices/new' : '/prices'}>{isOwner ? 'Add a service' : 'See the price list'}</Link>
          </Button>
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            {lines.map((line, index) => {
              const problem = areaProblem(line.area)
              return (
                <div key={line.key} role="group" aria-label={`Service ${index + 1}`} className="flex flex-col gap-3 rounded-xl border p-4">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`service-${line.key}`}>Service {lines.length > 1 ? index + 1 : ''}</Label>
                    <Select id={`service-${line.key}`} value={line.serviceId} onChange={(event) => change(line.key, { serviceId: event.target.value })}>
                      <option value="">Choose a service…</option>
                      {services.data.map((service) => (
                        <option key={service.id} value={String(service.id)}>
                          {service.name} ({formatRupees(service.rate_per_sqft)}/sq ft)
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`area-${line.key}`}>Area (square feet)</Label>
                    <Input
                      id={`area-${line.key}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={line.area}
                      aria-invalid={problem ? true : undefined}
                      aria-describedby={problem ? `area-error-${line.key}` : undefined}
                      onChange={(event) => change(line.key, { area: event.target.value })}
                    />
                    {problem ? (
                      <p id={`area-error-${line.key}`} className="text-base text-destructive">
                        {AREA_MESSAGES[problem]}
                      </p>
                    ) : null}
                  </div>
                  {lines.length > 1 ? (
                    <Button type="button" variant="ghost" className="self-start" onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}>
                      <Trash2 aria-hidden />
                      Remove service {index + 1}
                    </Button>
                  ) : null}
                </div>
              )
            })}

            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={lines.length >= MAX_LINES}
              onClick={() => setLines((current) => [...current, { key: nextKey.current++, serviceId: '', area: '' }])}
            >
              <Plus aria-hidden />
              Add another service
            </Button>

            {isOwner && technicians.data && technicians.data.length > 0 ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="technician">Show technician pay (optional)</Label>
                <Select id="technician" value={technicianId} onChange={(event) => setTechnicianId(event.target.value)}>
                  <option value="">No technician</option>
                  {technicians.data.map((tech) => (
                    <option key={tech.id} value={String(tech.id)}>
                      {tech.name}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </div>

          <div aria-live="polite" className="flex flex-col gap-3">
            {quote.isError && wanted !== null ? (
              <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive-soft p-4">
                <p className="text-base font-medium text-destructive">{quote.error.message}</p>
              </div>
            ) : null}
            {showing && quote.data ? (
              <Result quote={quote.data} showPay={isOwner && technicianId !== ''} stale={stale} />
            ) : (
              <p className="rounded-xl border border-dashed p-6 text-base text-muted-foreground">
                {wanted === null ? 'Choose a service and type the square feet to see the price.' : 'Working out the price…'}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  )
}
