import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { noteProblem } from '@/lib/text'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { completeMyJob, type MyJob } from './api'

/** Finishing a visit: an optional note, then a second, clear press. It cannot be undone and it starts the customer's warranty. */
export function FinishPanel({ job, onDone }: { job: MyJob; onDone: () => void }) {
  const queryClient = useQueryClient()
  const oneAtATime = useOneAtATime()
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState(false)
  const issue = noteProblem(note)

  const finish = useMutation({
    mutationFn: () => completeMyJob(job.id, note.trim() === '' ? null : note.trim()),
    onSuccess: (updated) => {
      queryClient.setQueryData(['my-job', job.id], updated)
      void queryClient.invalidateQueries({ queryKey: ['my-jobs'] })
      onDone()
    },
    onError: (error) => {
      // For example "This job is already completed.": show it, and refresh the visit so the screen matches the server.
      if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: ['my-job', job.id] })
    },
    onSettled: oneAtATime.finish,
  })
  const problem = finish.isError ? (finish.error instanceof ApiError ? (finish.error.status === 401 ? null : finish.error.message) : 'Something went wrong. Please try again.') : null

  return (
    <section aria-labelledby="finish" className="rounded-xl border p-4">
      <h2 id="finish" className="mb-3 text-lg font-semibold">
        Finish this visit
      </h2>
      <div className="mb-4 flex flex-col gap-2">
        <Label htmlFor="note">What was done? (optional)</Label>
        <Textarea id="note" rows={3} value={note} onChange={(event) => setNote(event.target.value)} aria-invalid={issue ? true : undefined} aria-describedby={issue ? 'note-error' : undefined} />
        {issue ? (
          <p id="note-error" className="text-base text-destructive">
            {issue}
          </p>
        ) : null}
        <p className="text-base text-muted-foreground">The office will read this. It also appears on the customer&apos;s service report, so write it for the customer.</p>
      </div>

      {asking ? (
        <div role="group" aria-label="Confirm finishing this visit" className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-background p-4">
          <p className="text-base font-medium">Mark this visit as done? This tells the office it is finished and starts the customer&apos;s warranty. It cannot be undone.</p>
          {problem ? (
            <p role="alert" className="text-base font-medium text-destructive">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button size="lg" disabled={finish.isPending || issue !== undefined} onClick={() => oneAtATime.start() && finish.mutate()}>
              {finish.isPending ? 'Saving…' : 'Yes, it is done'}
            </Button>
            <Button size="lg" variant="outline" disabled={finish.isPending} onClick={() => setAsking(false)}>
              Not yet
            </Button>
          </div>
        </div>
      ) : (
        <Button size="lg" className="w-full sm:w-auto" disabled={issue !== undefined} onClick={() => setAsking(true)}>
          Mark this visit as done
        </Button>
      )}
    </section>
  )
}
