import { useQuery } from '@tanstack/react-query'
import { Briefcase } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { listServices } from '@/features/prices/api'
import { listTechnicians } from '@/features/team/api'
import { usePageTitle } from '@/lib/usePageTitle'

import { useState } from 'react'

import { LineEditor } from './LineEditor'
import { PriceCard } from './PriceCard'
import { StickyTotal } from './StickyTotal'
import { useLivePrice, useQuoteLines } from './useQuoteLines'

export function QuotePage() {
  usePageTitle('Quote calculator')
  const user = useSignedInUser()
  const isOwner = user.role === 'owner'
  const { lines, change, add, remove } = useQuoteLines()
  const [technicianId, setTechnicianId] = useState('')

  const services = useQuery({ queryKey: ['services', { includeInactive: false }], queryFn: ({ signal }) => listServices({ includeInactive: false, signal }), staleTime: 30_000 })
  const technicians = useQuery({ queryKey: ['technicians'], queryFn: ({ signal }) => listTechnicians(signal), enabled: isOwner, staleTime: 60_000 })
  const { request, wanted, quote, showing, stale } = useLivePrice(lines, services.data, isOwner ? technicianId : '')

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
            <LineEditor lines={lines} services={services.data} onChange={change} onAdd={add} onRemove={remove} />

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

          <div aria-live="polite" className="flex min-w-0 flex-col gap-3">
            {quote.isError && wanted !== null ? (
              <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive-soft p-4">
                <p className="text-base font-medium text-destructive">{quote.error.message}</p>
              </div>
            ) : null}
            {showing && quote.data ? (
              <>
                <PriceCard quote={quote.data} showPay={isOwner && technicianId !== ''} stale={stale} />
                <p className="text-base text-muted-foreground">Nothing is saved. This is only a price.</p>
                {request && !stale ? (
                  <Button asChild size="lg">
                    <Link to="/jobs/new" state={{ lines: request.lines }}>
                      <Briefcase aria-hidden />
                      Make a job from this quote
                    </Link>
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="rounded-xl border border-dashed p-6 text-base text-muted-foreground">
                {wanted === null ? 'Choose a service and type the square feet to see the price.' : 'Working out the price…'}
              </p>
            )}
          </div>
        </div>
      )}
      {services.data && services.data.length > 0 && showing && quote.data ? <StickyTotal total={quote.data.total} stale={stale} /> : null}
    </>
  )
}
