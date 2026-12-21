import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/lib/usePageTitle'

import { parseCustomerId, updateCustomer } from './api'
import { buildPatch } from './buildPatch'
import { CustomerForm } from './CustomerForm'
import { CustomerNotFound } from './CustomerNotFound'
import type { CustomerFormInput } from './customerSchema'
import { ERASED_MESSAGE, isErased } from './erased'
import { useCustomer } from './useCustomer'

export function EditCustomerPage() {
  usePageTitle('Edit customer')
  const id = parseCustomerId(useParams().id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const query = useCustomer(id)
  const customer = query.data

  if (id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)) return <CustomerNotFound />
  if (!customer) {
    return query.isError ? (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    ) : (
      <p role="status" className="text-base text-muted-foreground">
        Loading customer…
      </p>
    )
  }

  if (isErased(customer)) {
    return (
      <>
        <PageHeader title="Edit customer" description={customer.name} />
        <p role="note" className="mb-4 max-w-xl rounded-lg bg-muted p-3 text-base">
          {ERASED_MESSAGE} It cannot be edited.
        </p>
        <Button asChild variant="outline" size="lg">
          <Link to={`/customers/${customer.id}`}>Back to customer</Link>
        </Button>
      </>
    )
  }

  const defaults: CustomerFormInput = {
    name: customer.name, phone: customer.phone, area: customer.area ?? '', address: customer.address ?? '', notes: customer.notes ?? '', whatsappOptOut: customer.whatsapp_opt_out,
  }
  return (
    <>
      <PageHeader title="Edit customer" description={customer.name} />
      <CustomerForm
        key={customer.id}
        defaults={defaults}
        submitLabel="Save changes"
        showOptOut={false}
        requireChange
        excludeCustomerId={customer.id}
        shouldCheckDuplicate={(values) => values.phone !== customer.phone}
        cancelTo={`/customers/${customer.id}`}
        save={async (values) => {
          const patch = buildPatch(customer, values)
          if (Object.keys(patch).length > 0) {
            const updated = await updateCustomer(customer.id, patch)
            queryClient.setQueryData(['customer', customer.id], updated)
            void queryClient.invalidateQueries({ queryKey: ['customers'] }) // the list shows the new details
          }
          navigate(`/customers/${customer.id}`, { state: { saved: true } })
        }}
      />
    </>
  )
}
