import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { formatMomentDate, formatRupees } from '@/lib/format'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { recordPayment, undoPayment, type Bill, type PaymentMethod } from './api'
import { METHODS, paidWords } from './payment'

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}

/**
 * Taking the payment, and (for the owner) taking it back. Both ask a second, clear question first: recording a payment
 * can be undone only by the owner, and undoing one changes the books.
 */
export function PaymentPanel({ bill, isOwner, onChanged }: { bill: Bill; isOwner: boolean; onChanged: (message: string) => void }) {
  const queryClient = useQueryClient()
  const oneAtATime = useOneAtATime()
  const [asking, setAsking] = useState<PaymentMethod | 'undo' | null>(null)

  /** After the bill changes: show the new version at once, and mark what lists or counts bills as out of date. */
  const afterChange = (updated: Bill) => {
    queryClient.setQueryData(['bill', bill.id], updated)
    void queryClient.invalidateQueries({ queryKey: ['bills'] })
    void queryClient.invalidateQueries({ queryKey: ['bill-of-job', bill.job_id] })
    void queryClient.invalidateQueries({ queryKey: ['overview'] })
    setAsking(null)
  }
  const onError = (error: unknown) => {
    // "Already paid" (someone else recorded it a moment ago): show it, and refresh so the screen matches the server.
    if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: ['bill', bill.id] })
  }

  const pay = useMutation({
    mutationFn: (method: PaymentMethod) => recordPayment(bill.id, method),
    onSuccess: (updated) => {
      afterChange(updated)
      onChanged(`Recorded: paid ${paidWords(updated.payment_method)}.`)
    },
    onError,
    onSettled: oneAtATime.finish,
  })
  const undo = useMutation({
    mutationFn: () => undoPayment(bill.id),
    onSuccess: (updated) => {
      afterChange(updated)
      onChanged('The payment was taken back. The bill is unpaid again.')
    },
    onError,
    onSettled: oneAtATime.finish,
  })
  const busy = pay.isPending || undo.isPending
  const problem = pay.isError ? sentence(pay.error) : undo.isError ? sentence(undo.error) : null
  const amount = formatRupees(bill.amount)

  if (bill.status === 'paid') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-base font-medium">
          Paid {paidWords(bill.payment_method)}
          {bill.paid_at ? ` on ${formatMomentDate(bill.paid_at)}` : ''}.
        </p>
        {isOwner ? (
          asking === 'undo' ? (
            <div role="group" aria-label="Confirm taking the payment back" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
              <p className="text-base font-medium text-destructive">Put this bill back to unpaid? Use this only if the payment was recorded by mistake. It is kept in the record of changes.</p>
              {problem ? (
                <p role="alert" className="text-base font-medium text-destructive">
                  {problem}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3">
                <Button variant="destructive" size="lg" disabled={busy} onClick={() => oneAtATime.start() && undo.mutate()}>
                  {undo.isPending ? 'Saving…' : 'Yes, take it back'}
                </Button>
                <Button variant="outline" size="lg" disabled={busy} onClick={() => setAsking(null)}>
                  Keep it paid
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" size="lg" className="self-start text-destructive" onClick={() => { undo.reset(); setAsking('undo') }}>
              Undo this payment
            </Button>
          )
        ) : (
          <p className="text-base text-muted-foreground">Only the owner can take a payment back.</p>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-base font-medium">Not paid yet. When the customer pays, record how.</p>
      {asking !== null && asking !== 'undo' ? (
        <div role="group" aria-label="Confirm the payment" className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-background p-4">
          <p className="text-base font-medium">
            Record {amount} as paid {paidWords(asking)}? {isOwner ? 'You can undo it later.' : 'Only the owner can undo it.'}
          </p>
          {problem ? (
            <p role="alert" className="text-base font-medium text-destructive">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button size="lg" disabled={busy} onClick={() => oneAtATime.start() && pay.mutate(asking)}>
              {pay.isPending ? 'Saving…' : 'Yes, record it'}
            </Button>
            <Button variant="outline" size="lg" disabled={busy} onClick={() => setAsking(null)}>
              Not yet
            </Button>
          </div>
        </div>
      ) : (
        <div role="group" aria-label="How did the customer pay?" className="flex flex-wrap gap-3">
          {METHODS.map((method) => (
            <Button key={method.value} size="lg" variant="outline" className="flex-1 sm:flex-none" onClick={() => { pay.reset(); setAsking(method.value) }}>
              {method.button}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
