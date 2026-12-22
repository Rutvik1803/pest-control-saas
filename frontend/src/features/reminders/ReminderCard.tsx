import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'
import { formatMomentDate, formatWeekdayDate } from '@/lib/format'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { safeWhatsAppLink } from '@/lib/whatsapp'

import { confirmJob } from '@/features/jobs/api'
import { useAfterJobChange } from '@/features/jobs/useJobCache'

import { markSent, optOutCustomer, reopenReminder, skipReminder, type Reminder } from './api'
import { KIND_LABELS } from './views'

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}

export type Change = { message: string; undoId: number | null; link?: { to: string; label: string } }

/**
 * One reminder: who, what the message says, and what to do. Nothing is sent by this app: "Open in WhatsApp" opens WhatsApp with the
 * message already typed, a person presses Send there, and then taps "I sent it" here.
 */
export function ReminderCard({ reminder, onChanged, onStale }: { reminder: Reminder; onChanged: (change: Change) => void; onStale: (message: string) => void }) {
  const lock = useOneAtATime()
  const queryClient = useQueryClient()
  const afterJobChange = useAfterJobChange()
  const [opened, setOpened] = useState(false)
  const link = safeWhatsAppLink(reminder.whatsapp_link)
  const stopped = reminder.customer.whatsapp_opt_out

  const run = useMutation({
    mutationFn: (action: 'sent' | 'skip' | 'reopen') => (action === 'sent' ? markSent(reminder.id) : action === 'skip' ? skipReminder(reminder.id) : reopenReminder(reminder.id)),
    onSuccess: (_updated, action) => {
      const who = reminder.customer.name
      onChanged(
        action === 'sent' ? { message: `Marked as sent: ${who}.`, undoId: reminder.id } : action === 'skip' ? { message: `Skipped: ${who}.`, undoId: reminder.id } : { message: `Put back to send: ${who}.`, undoId: null },
      )
    },
    onError: (error) => {
      // "This reminder is not pending" (someone else handled it a moment ago): the card is about to disappear, so the reason is told
      // at the top of the page, where it stays, and the lists look again.
      if (error instanceof ApiError && error.status === 409) onStale(`${reminder.customer.name}: ${error.message}`)
    },
    onSettled: lock.finish,
  })
  const [askingStop, setAskingStop] = useState(false)
  const confirmed = useMutation({
    mutationFn: () => confirmJob(reminder.job_id as number), // the server also skips this job's waiting confirmation reminder
    onSuccess: (job) => {
      afterJobChange(job) // the job page, the jobs lists and Home all show the confirmation now
      onChanged({ message: `Recorded: ${reminder.customer.name} confirmed the visit. This reminder is done.`, undoId: null, link: { to: `/jobs/${reminder.job_id}`, label: 'Open the job (to undo)' } })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) onStale(`${reminder.customer.name}: ${error.message}`)
    },
    onSettled: lock.finish,
  })
  const stop = useMutation({
    mutationFn: () => optOutCustomer(reminder.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customer', reminder.customer.id] }) // their page now says WhatsApp is off
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      onChanged({ message: `WhatsApp messages are off for ${reminder.customer.name}. Their waiting reminders were skipped.`, undoId: null, link: { to: `/customers/${reminder.customer.id}`, label: 'Open the customer (to turn it back on)' } })
    },
    onSettled: lock.finish,
  })
  const extraProblem = confirmed.isError && !(confirmed.error instanceof ApiError && confirmed.error.status === 409) ? sentence(confirmed.error) : stop.isError ? sentence(stop.error) : null
  const busy = run.isPending || confirmed.isPending || stop.isPending
  // "Already handled by someone else" is told at the top of the page (the card is about to go), so the card does not also say it.
  const handledElsewhere = run.error instanceof ApiError && run.error.status === 409
  const problem = run.isError && !handledElsewhere ? sentence(run.error) : null
  const go = (action: 'sent' | 'skip' | 'reopen') => () => lock.start() && run.mutate(action)

  const pending = reminder.status === 'pending'
  const context = [reminder.scheduled_date && reminder.kind === 'job_confirmation' ? `Visit on ${formatWeekdayDate(reminder.scheduled_date)}` : null, pending ? `Due ${formatWeekdayDate(reminder.due_on)}` : null].filter(Boolean).join(' · ')

  return (
    <li className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-medium text-muted-foreground">{KIND_LABELS[reminder.kind]}</p>
          <p className="text-lg font-semibold break-words">
            <Link to={`/customers/${reminder.customer.id}`} className="inline-flex min-h-11 max-w-full items-center text-primary underline-offset-4 hover:underline">
              <span className="min-w-0 break-words">{reminder.customer.name}</span>
            </Link>
          </p>
        </div>
        {reminder.status === 'sent' ? <Badge tone="success">Sent</Badge> : reminder.status === 'skipped' ? <Badge tone="quiet">Skipped</Badge> : <Badge tone="info">To send</Badge>}
      </div>
      {context ? <p className="text-base">{context}</p> : null}

      <div className="rounded-lg bg-muted p-3">
        <h3 className="mb-1 text-base font-semibold">Message</h3>
        <p className="text-base break-words whitespace-pre-wrap">{reminder.message}</p>
        {pending ? <p className="mt-2 text-base text-muted-foreground">You can change it in WhatsApp before you send.</p> : null}
      </div>

      {problem || extraProblem ? (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {problem ?? extraProblem}
        </p>
      ) : null}

      {pending ? (
        stopped ? (
          <>
            <p className="rounded-lg bg-warning-soft p-3 text-base font-medium text-warning">This customer said STOP, so no WhatsApp messages are sent to them.</p>
            <Button size="lg" variant="outline" className="w-full sm:w-auto sm:self-start" disabled={run.isPending} onClick={go('skip')}>
              Skip this one
            </Button>
          </>
        ) : (
          <>
            {link ? (
              <Button asChild size="lg" variant={opened ? 'outline' : 'default'} className="w-full sm:w-auto sm:self-start">
                <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
                  <MessageCircle aria-hidden />
                  Open in WhatsApp
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </Button>
            ) : (
              <div className="flex flex-col items-start gap-2 rounded-lg bg-warning-soft p-3">
                <p className="text-base font-medium text-warning">{reminder.link_problem ?? 'WhatsApp cannot be opened for this reminder.'}</p>
                <Button asChild variant="outline">
                  <Link to={`/customers/${reminder.customer.id}/edit`}>Fix the number</Link>
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <Button size="lg" variant={opened ? 'default' : 'outline'} disabled={busy} onClick={go('sent')}>
                {run.isPending ? 'Saving…' : 'I sent it'}
              </Button>
              <Button size="lg" variant="ghost" disabled={busy} onClick={go('skip')}>
                Skip
              </Button>
            </div>
            <div className="flex flex-col gap-2 border-t pt-3">
              <p className="text-base text-muted-foreground">If the customer replied in WhatsApp:</p>
              {askingStop ? (
                <div role="group" aria-label="Confirm the customer said STOP" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
                  <p className="text-base font-medium text-destructive">
                    Stop all WhatsApp messages to {reminder.customer.name}? Their waiting reminders are skipped and none are made for them again. This sends nothing to them.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="destructive" size="lg" disabled={busy} onClick={() => lock.start() && stop.mutate()}>
                      {stop.isPending ? 'Saving…' : 'Yes, stop the messages'}
                    </Button>
                    <Button variant="outline" size="lg" disabled={busy} onClick={() => setAskingStop(false)}>
                      Not yet
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {reminder.kind === 'job_confirmation' && reminder.job_id !== null ? (
                    <Button variant="outline" size="lg" disabled={busy} onClick={() => lock.start() && confirmed.mutate()}>
                      {confirmed.isPending ? 'Saving…' : 'The customer confirmed'}
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="lg" className="text-destructive" disabled={busy} onClick={() => { stop.reset(); setAskingStop(true) }}>
                    The customer said STOP
                  </Button>
                </div>
              )}
            </div>
          </>
        )
      ) : (
        <div className="flex flex-col items-start gap-2">
          {reminder.status === 'sent' && reminder.sent_at ? <p className="text-base">Sent on {formatMomentDate(reminder.sent_at)}.</p> : null}
          <Button variant="outline" size="lg" disabled={run.isPending} onClick={go('reopen')}>
            {reminder.status === 'sent' ? 'Not sent after all' : 'Put it back to send'}
          </Button>
        </div>
      )}
    </li>
  )
}
