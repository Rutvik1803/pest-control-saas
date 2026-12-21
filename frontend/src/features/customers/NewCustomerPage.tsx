import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { usePageTitle } from '@/lib/usePageTitle'

import { createCustomer } from './api'
import { CustomerForm } from './CustomerForm'
import type { CustomerFormInput } from './customerSchema'

const EMPTY: CustomerFormInput = { name: '', phone: '', area: '', address: '', notes: '', whatsappOptOut: false }

export function NewCustomerPage() {
  usePageTitle('Add customer')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return (
    <>
      <PageHeader title="Add customer" description="Name and phone are needed. The rest can be added later." />
      <CustomerForm
        defaults={EMPTY}
        submitLabel="Save customer"
        showOptOut
        shouldCheckDuplicate={() => true}
        cancelTo="/customers"
        save={async (values) => {
          const created = await createCustomer({
            name: values.name,
            phone: values.phone,
            area: values.area,
            address: values.address,
            notes: values.notes,
            whatsapp_opt_out: values.whatsappOptOut,
          })
          void queryClient.invalidateQueries({ queryKey: ['customers'] }) // the list must show the new customer
          navigate('/customers', { state: { added: created.name } })
        }}
      />
    </>
  )
}
