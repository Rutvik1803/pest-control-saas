import { useMutation } from '@tanstack/react-query'
import { MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/Badge'
import { Button } from '@/components/ui/button'
import { formatMomentDate, formatWeekdayDate } from '@/lib/format'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { safeWhatsAppLink } from '@/lib/whatsapp'

import { markSent, reopenReminder, skipReminder, type Reminder } from './api'
import { KIND_LABELS } from './views'

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}

type Change = { message: string; undoId: number | null }

/**
 * One reminder: who, what the message says, and what to do. Nothing is sent by this app: "Open in WhatsApp" opens WhatsApp with the
 * message already typed, a person presses Send there, and then taps "I sent it" here.
 */
export function ReminderCard({ reminder, onChanged, onStale }: { reminder: Reminder; onChanged: (change: Change) => void; onStale: (message: string) => void }) {
  const lock = useOneAtATime()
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

      {problem ? (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {problem}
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
              <Button size="lg" variant={opened ? 'default' : 'outline'} disabled={run.isPending} onClick={go('sent')}>
                {run.isPending ? 'Saving…' : 'I sent it'}
              </Button>
              <Button size="lg" variant="ghost" disabled={run.isPending} onClick={go('skip')}>
                Skip
              </Button>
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
