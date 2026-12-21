import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'

import { updateCustomer, type Customer } from './api'

/**
 * Whether this customer gets WhatsApp reminders. The app never reads replies, so when a customer says STOP the office
 * records it here. Turning it off also skips anything already waiting for them (the server does that).
 */
export function WhatsAppControl({ customer }: { customer: Customer }) {
  const queryClient = useQueryClient()
  const [done, setDone] = useState<string | null>(null)
  const change = useMutation({
    mutationFn: (optOut: boolean) => updateCustomer(customer.id, { whatsapp_opt_out: optOut }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['customer', updated.id], updated)
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      setDone(updated.whatsapp_opt_out ? 'WhatsApp messages are now off for this customer. Anything waiting for them was skipped.' : 'WhatsApp messages are on again for this customer.')
    },
  })
  const off = customer.whatsapp_opt_out
  const failure = change.error instanceof ApiError && change.error.status !== 401 ? change.error.message : change.isError && !(change.error instanceof ApiError) ? 'Something went wrong. Please try again.' : null

  return (
    <section aria-labelledby="whatsapp-heading" className="rounded-xl border p-4">
      <h2 id="whatsapp-heading" className="mb-2 text-lg font-semibold">
        WhatsApp messages
      </h2>
      <p className="mb-3 text-base">
        {off ? 'This customer said STOP, so no WhatsApp messages are sent to them.' : 'This customer can be sent WhatsApp reminders.'}
      </p>
      {done ? (
        <p role="status" className="mb-3 rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          {done}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="mb-3 rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {failure}
        </p>
      ) : null}
      <Button
        variant={off ? 'outline' : 'secondary'}
        size="lg"
        disabled={change.isPending}
        onClick={() => {
          setDone(null)
          change.mutate(!off)
        }}
      >
        {change.isPending ? 'Saving…' : off ? 'Allow WhatsApp messages again' : 'Stop WhatsApp messages'}
      </Button>
      {!off ? <p className="mt-2 text-base text-muted-foreground">Use this when the customer replies STOP. Reminders already waiting for them will be skipped.</p> : null}
    </section>
  )
}
