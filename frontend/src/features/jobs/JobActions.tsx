import { useMutation } from '@tanstack/react-query'
import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { cancelJob, confirmJob, unconfirmJob, type Job } from './api'
import { useAfterJobChange } from './useJobCache'

function failure(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is taking the person to sign in
}

/** What can be done to a job that is not finished: schedule or change it, record the customer's answer, or cancel it. */
export function JobActions({ job, onDone }: { job: Job; onDone: (message: string) => void }) {
  const afterChange = useAfterJobChange()
  const [askingToCancel, setAskingToCancel] = useState(false)
  const oneAtATime = useOneAtATime() // shared: nothing else is sent while one change is on its way

  const confirmation = useMutation({
    mutationFn: (confirmed: boolean) => (confirmed ? confirmJob(job.id) : unconfirmJob(job.id)),
    onSuccess: (updated) => {
      afterChange(updated)
      onDone(updated.customer_confirmed ? 'Recorded: the customer confirmed the visit.' : 'Recorded: the customer has not confirmed.')
    },
    onSettled: oneAtATime.finish,
  })
  const cancel = useMutation({
    mutationFn: () => cancelJob(job.id),
    onSuccess: (updated) => {
      afterChange(updated)
      setAskingToCancel(false)
      onDone('Job cancelled. Its WhatsApp reminders were skipped.')
    },
    onSettled: oneAtATime.finish,
  })
  const confirmationProblem = confirmation.isError ? failure(confirmation.error) : null
  const cancelProblem = cancel.isError ? failure(cancel.error) : null

  return (
    <section aria-labelledby="actions" className="rounded-xl border p-4">
      <h2 id="actions" className="mb-3 text-lg font-semibold">
        What you can do
      </h2>
      <div className="flex flex-col gap-3">
        <Button asChild size="lg" variant={job.status === 'quoted' ? 'default' : 'outline'}>
          <Link to={`/jobs/${job.id}/edit`}>
            <CalendarClock aria-hidden />
            {job.status === 'quoted' ? 'Schedule this job' : 'Change the technician, date or notes'}
          </Link>
        </Button>

        {job.status === 'scheduled' ? (
          <div className="flex flex-col gap-2">
            <p className="text-base text-muted-foreground">
              When the customer says yes (in WhatsApp or on the phone), record it here. This sends nothing to the customer.
            </p>
            {confirmationProblem ? (
              <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
                {confirmationProblem}
              </p>
            ) : null}
            <Button size="lg" variant="secondary" disabled={confirmation.isPending} onClick={() => oneAtATime.start() && confirmation.mutate(!job.customer_confirmed)}>
              {confirmation.isPending ? 'Saving…' : job.customer_confirmed ? 'Undo: the customer has not confirmed' : 'The customer confirmed the visit'}
            </Button>
          </div>
        ) : null}

        {askingToCancel ? (
          <div role="group" aria-label="Confirm cancelling this job" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-background p-4">
            <p className="text-base font-medium text-destructive">Cancel this job? This cannot be undone. Its WhatsApp reminders will be skipped.</p>
            {cancelProblem ? (
              <p role="alert" className="text-base font-medium text-destructive">
                {cancelProblem}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button variant="destructive" size="lg" disabled={cancel.isPending} onClick={() => oneAtATime.start() && cancel.mutate()}>
                {cancel.isPending ? 'Cancelling…' : 'Yes, cancel this job'}
              </Button>
              <Button variant="outline" size="lg" disabled={cancel.isPending} onClick={() => setAskingToCancel(false)}>
                Keep the job
              </Button>
            </div>
          </div>
        ) : (
          <Button size="lg" variant="ghost" className="self-start text-destructive" onClick={() => setAskingToCancel(true)}>
            Cancel this job
          </Button>
        )}
      </div>
    </section>
  )
}
