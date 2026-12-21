import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { canonicalAmount } from '@/lib/decimal'
import { parseId } from '@/lib/ids'
import { usePageTitle } from '@/lib/usePageTitle'

import { listServices, updateService } from './api'
import { buildServicePatch } from './buildServicePatch'
import type { ServiceFormInput } from './serviceSchema'
import { ServiceForm } from './ServiceForm'

function NotFound() {
  return (
    <>
      <PageHeader title="Service not found" />
      <p className="mb-4 text-base">We could not find that service.</p>
      <Button asChild variant="outline" size="lg">
        <Link to="/prices">Back to the price list</Link>
      </Button>
    </>
  )
}

export function EditServicePage() {
  usePageTitle('Change service')
  const id = parseId(useParams().id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // There is no "one service" endpoint: the list (including switched-off services) is small, so find it there.
  const query = useQuery({ queryKey: ['services', { includeInactive: true }], queryFn: ({ signal }) => listServices({ includeInactive: true, signal }), staleTime: 30_000 })

  if (id === null) return <NotFound />
  if (query.isPending) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        Loading the service…
      </p>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    )
  }
  const service = query.data.find((s) => s.id === id)
  if (!service) return <NotFound />

  const defaults: ServiceFormInput = {
    name: service.name, pestType: service.pest_type, rate: canonicalAmount(service.rate_per_sqft) ?? service.rate_per_sqft, warrantyMonths: String(service.warranty_months), isActive: service.is_active,
  }
  return (
    <>
      <PageHeader title="Change service" description={service.name} />
      <ServiceForm
        key={service.id}
        defaults={defaults}
        submitLabel="Save changes"
        editing={{ originalRate: service.rate_per_sqft }}
        cancelTo="/prices"
        save={async (values) => {
          const patch = buildServicePatch(service, values)
          if (Object.keys(patch).length > 0) {
            await updateService(service.id, patch)
            void queryClient.invalidateQueries({ queryKey: ['services'] }) // the price list and the calculator must show the new price
          }
          navigate('/prices', { state: { saved: values.name } })
        }}
      />
    </>
  )
}
