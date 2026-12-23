import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { downloadJson } from '@/lib/download'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { eraseCustomer, exportCustomer, type Customer, type Erasure } from './api'

/** The exact word the server wants. Typing it is the second "are you sure". */
export const ERASE_WORD = 'ERASE'

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is already taking the person to sign in
}

/**
 * The customer's right to see their data and to have it erased (owner only). Downloading makes a file on this device and keeps
 * nothing in the app. Erasing cannot be undone, so it needs the word ERASE typed.
 */
export function PrivacySection({ customer, onErased }: { customer: Customer; onErased: (result: Erasure) => void }) {
  const queryClient = useQueryClient()
  const exportLock = useOneAtATime()
  const eraseLock = useOneAtATime()
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const [downloaded, setDownloaded] = useState<string | null>(null)

  const download = useMutation({
    // The data is written to the file and let go inside this function: it never reaches the screen's memory.
    mutationFn: async () => {
      const filename = `customer-${customer.id}-data.json`
      downloadJson(filename, await exportCustomer(customer.id))
      return filename
    },
    onSuccess: (filename) => setDownloaded(filename),
    onSettled: exportLock.finish,
  })
  const erase = useMutation({
    mutationFn: () => eraseCustomer(customer.id),
    onSuccess: (result) => {
      setAsking(false)
      setTyped('')
      onErased(result)
      // Names, phones and photos appear all over the app (lists, jobs, bills, reminders, warranties): everything is read again.
      void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'session' })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: ['customer', customer.id] }) // already erased: show it as it is
    },
    onSettled: eraseLock.finish,
  })
  const ready = typed === ERASE_WORD

  return (
    // The name is in several sentences below, and can be any length: let any of them break anywhere.
    <section aria-labelledby="privacy-heading" className="flex min-w-0 flex-col gap-4 rounded-xl border p-4 [overflow-wrap:anywhere]">
      <h2 id="privacy-heading" className="text-lg font-semibold">
        Their personal data
      </h2>
      <p className="text-base text-muted-foreground">If this customer asks to see their data, or asks you to delete it. Only the owner can do either.</p>

      <div className="flex flex-col items-start gap-3">
        <Button variant="outline" size="lg" disabled={download.isPending} onClick={() => { setDownloaded(null); download.reset(); if (exportLock.start()) download.mutate() }}>
          {download.isPending ? 'Preparing…' : 'Download their data'}
        </Button>
        {downloaded ? (
          <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
            Downloaded {downloaded}. It holds {customer.name}&rsquo;s personal details: keep it safe and give it only to them.
          </p>
        ) : null}
        {download.isError && sentence(download.error) ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {sentence(download.error)}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col items-start gap-3 border-t pt-4">
        {asking ? (
          <div role="group" aria-label={`Confirm erasing ${customer.name}`} className="flex w-full flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
            <p className="text-base font-medium text-destructive">Erase {customer.name}&rsquo;s personal data for good?</p>
            <ul className="list-disc pl-5 text-base">
              <li>Their name, phone, address, area and notes are replaced. The name becomes &ldquo;Erased customer #{customer.id}&rdquo;.</li>
              <li>Their photos are deleted for good, and the notes on their jobs are cleared.</li>
              <li>Waiting WhatsApp reminders are skipped, and none are made for them again.</li>
              <li>Their jobs and bills stay, with their numbers, so your accounts still add up.</li>
              <li>It cannot be undone.</li>
            </ul>
            <p className="text-base text-muted-foreground">If they asked for a copy of their data, download it first.</p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="erase-word">Type {ERASE_WORD} to confirm</Label>
              <Input id="erase-word" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={typed} onChange={(event) => { erase.reset(); setTyped(event.target.value) }} className="max-w-xs" />
            </div>
            {erase.isError && sentence(erase.error) ? (
              <p role="alert" className="text-base font-medium text-destructive">
                {sentence(erase.error)}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button variant="destructive" size="lg" disabled={!ready || erase.isPending} onClick={() => ready && eraseLock.start() && erase.mutate()}>
                {erase.isPending ? 'Erasing…' : 'Erase for good'}
              </Button>
              <Button variant="outline" size="lg" disabled={erase.isPending} onClick={() => { erase.reset(); setAsking(false); setTyped('') }}>
                Not now
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="lg" className="text-destructive" onClick={() => { erase.reset(); setAsking(true) }}>
            Erase their personal data
          </Button>
        )}
      </div>
    </section>
  )
}
