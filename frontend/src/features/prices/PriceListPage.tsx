import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useSignedInUser } from '@/features/auth/sessionContext'
import { formatRupees } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { listServices, pestLabel, type Service } from './api'

function monthsText(months: number): string {
  return months === 0 ? 'No warranty' : `${months} ${months === 1 ? 'month' : 'months'} warranty`
}

function ServiceRow({ service, canEdit }: { service: Service; canEdit: boolean }) {
  return (
    <li className="flex items-start justify-between gap-3 rounded-xl border p-4">
      <div className="min-w-0">
        <p className="text-lg font-semibold break-words">{service.name}</p>
        <p className="text-base">
          {formatRupees(service.rate_per_sqft)} per sq ft · {pestLabel(service.pest_type)}
        </p>
        <p className="text-base text-muted-foreground">{monthsText(service.warranty_months)}</p>
        {!service.is_active ? <span className="mt-2 inline-block rounded-full bg-muted px-2.5 py-1 text-sm font-medium text-muted-foreground">Switched off</span> : null}
      </div>
      {canEdit ? (
        <Button asChild variant="outline" size="lg" className="shrink-0">
          <Link to={`/prices/${service.id}/edit`} aria-label={`Edit ${service.name}`}>
            <Pencil aria-hidden />
            Edit
          </Link>
        </Button>
      ) : null}
    </li>
  )
}

export function PriceListPage() {
  usePageTitle('Price list')
  const user = useSignedInUser()
  const isOwner = user.role === 'owner'
  const location = useLocation()
  const navigate = useNavigate()
  const [saved] = useState<string | null>(() => (location.state as { saved?: string } | null)?.saved ?? null)
  useEffect(() => {
    if (saved) navigate(location.pathname, { replace: true, state: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const [includeInactive, setIncludeInactive] = useState(false)
  const query = useQuery({ queryKey: ['services', { includeInactive }], queryFn: ({ signal }) => listServices({ includeInactive, signal }), staleTime: 30_000 })
  const services = query.data ?? []

  const addButton = isOwner ? (
    <Button asChild size="lg">
      <Link to="/prices/new">
        <Plus aria-hidden />
        Add service
      </Link>
    </Button>
  ) : null

  return (
    <>
      <PageHeader title="Price list" description={isOwner ? 'What you charge per square foot.' : 'What we charge per square foot. Only the owner can change prices.'} action={addButton} />

      {saved ? (
        <p role="status" className="mb-4 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          Saved {saved}.
        </p>
      ) : null}

      <label className="mb-4 flex min-h-11 items-center gap-3 text-base">
        <input type="checkbox" className="size-6 shrink-0 accent-primary" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
        Show services that are switched off
      </label>

      {query.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Loading the price list…
        </p>
      ) : query.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
          <p className="text-base font-medium text-destructive">{query.error.message}</p>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : services.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
          <p className="text-base">{isOwner ? 'No services yet. Add the services you sell, with their price per square foot.' : 'No services yet. The owner adds them.'}</p>
          {addButton}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {services.map((service) => (
            <ServiceRow key={service.id} service={service} canEdit={isOwner} />
          ))}
        </ul>
      )}
    </>
  )
}
