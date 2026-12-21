import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { usePageTitle } from '@/lib/usePageTitle'

import { createService } from './api'
import type { ServiceFormInput } from './serviceSchema'
import { ServiceForm } from './ServiceForm'

const EMPTY: ServiceFormInput = { name: '', pestType: '', rate: '', warrantyMonths: '0', isActive: true }

export function NewServicePage() {
  usePageTitle('Add service')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <>
      <PageHeader title="Add service" description="Something you sell, and its price per square foot." />
      <ServiceForm
        defaults={EMPTY}
        submitLabel="Save service"
        cancelTo="/prices"
        save={async (values) => {
          const created = await createService({ name: values.name, pest_type: values.pestType as 'cockroach', rate_per_sqft: values.rate, warranty_months: values.warrantyMonths })
          void queryClient.invalidateQueries({ queryKey: ['services'] }) // the price list and the calculator must show it
          navigate('/prices', { state: { saved: created.name } })
        }}
      />
    </>
  )
}
