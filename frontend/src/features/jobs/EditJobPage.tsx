import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useBusinessToday } from '@/features/overview/useToday'
import { listTechnicians } from '@/features/team/api'
import { useOneAtATime } from '@/lib/useOneAtATime'
import { usePageTitle } from '@/lib/usePageTitle'

import { getJob, parseJobId, updateJob, type Job } from './api'
import { buildJobPatch } from './buildJobPatch'
import { DATE_MESSAGES, dateProblem } from './jobInput'
import { OutcomeNote, ScheduleFields } from './ScheduleFields'
import { useAfterJobChange } from './useJobCache'

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

function Message({ title, children, back }: { title: string; children: string; back: string }) {
  return (
    <>
      <PageHeader title={title} />
      <p className="mb-4 text-base">{children}</p>
      <Button asChild variant="outline" size="lg">
        <Link to={back}>Back</Link>
      </Button>
    </>
  )
}

/** The form itself, mounted only once the job is loaded, so its starting values are the job's. */
function EditForm({ job }: { job: Job }) {
  const navigate = useNavigate()
  const afterChange = useAfterJobChange()
  const today = useBusinessToday()
  const technicians = useQuery({ queryKey: ['technicians'], queryFn: ({ signal }) => listTechnicians(signal), staleTime: 60_000 })
  const [technicianId, setTechnicianId] = useState(job.technician ? String(job.technician.id) : '')
  const [date, setDate] = useState(job.scheduled_date ?? '')
  const [notes, setNotes] = useState(job.notes ?? '')
  const [problem, setProblem] = useState<{ technician?: string; date?: string; notes?: string; general?: string }>({})
  const oneAtATime = useOneAtATime()

  const dateIssue = dateProblem(date, today)
  const notesIssue = notes.length > 2000 ? 'Use at most 2000 characters.' : CONTROL.test(notes) ? 'That contains a character that cannot be saved.' : undefined
  const patch = buildJobPatch(job, { technicianId, date, notes })
  const changed = Object.keys(patch).length > 0
  const technicianName = technicians.data?.find((t) => String(t.id) === technicianId)?.name

  const save = useMutation({
    mutationFn: () => updateJob(job.id, patch),
    onSuccess: (updated) => {
      afterChange(updated)
      navigate(`/jobs/${job.id}`, { state: { saved: true } })
    },
    onSettled: oneAtATime.finish,
    onError: (error) => {
      if (!(error instanceof ApiError)) return setProblem({ general: 'Something went wrong. Please try again.' })
      if (error.status === 401) return
      if (error.status === 404 && /technician/i.test(error.message)) return setProblem({ technician: error.message })
      if (/date/i.test(error.message) && (error.status === 422 || error.status === 400)) return setProblem({ date: error.message })
      if (error.fieldErrors['notes']) return setProblem({ notes: error.fieldErrors['notes'] })
      setProblem({ general: error.message }) // for example: "A finished job cannot be changed."
    },
  })

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setProblem({})
    if (!changed || dateIssue || notesIssue || !oneAtATime.start()) return
    save.mutate()
  }

  return (
    <>
      <PageHeader title={job.status === 'quoted' ? 'Schedule job' : 'Change job'} description={job.customer.name} />
      <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-4">
        {problem.general ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {problem.general}
          </p>
        ) : null}
        <ScheduleFields
          technicians={technicians.data}
          technicianId={technicianId}
          onTechnicianChange={setTechnicianId}
          date={date}
          onDateChange={setDate}
          today={today}
          errors={{ technician: problem.technician, date: dateIssue ? DATE_MESSAGES[dateIssue] : problem.date }}
          allowNoTechnician={!job.technician}
          allowClearDate={!job.scheduled_date}
        />
        <OutcomeNote technicianId={technicianId} date={date} technicianName={technicianName} editing />
        <div className="flex flex-col gap-2">
          <Label htmlFor="notes">Notes for the technician</Label>
          <Textarea id="notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} aria-invalid={problem.notes || notesIssue ? true : undefined} aria-describedby={problem.notes || notesIssue ? 'notes-error' : undefined} />
          {problem.notes || notesIssue ? (
            <p id="notes-error" className="text-base text-destructive">
              {problem.notes ?? notesIssue}
            </p>
          ) : null}
        </div>
        <Button type="submit" size="lg" disabled={!changed || save.isPending}>
          {save.isPending ? 'Saving…' : job.status === 'quoted' && technicianId !== '' && date !== '' ? 'Schedule job' : 'Save changes'}
        </Button>
        <Button asChild variant="ghost" size="lg">
          <Link to={`/jobs/${job.id}`}>Cancel</Link>
        </Button>
      </form>
    </>
  )
}

export function EditJobPage() {
  usePageTitle('Change job')
  const id = parseJobId(useParams().id)
  const query = useQuery({ queryKey: ['job', id], queryFn: ({ signal }) => getJob(id as number, signal), enabled: id !== null, staleTime: 15_000 })

  if (id === null || (query.isError && query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <Message title="Job not found" back="/jobs">
        We could not find that job.
      </Message>
    )
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
        <p className="text-base font-medium text-destructive">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    )
  }
  if (!query.data) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        Loading the job…
      </p>
    )
  }
  const job = query.data
  if (job.status === 'completed' || job.status === 'cancelled') {
    return (
      <Message title="Cannot be changed" back={`/jobs/${job.id}`}>
        {job.status === 'completed' ? 'A finished job cannot be changed.' : 'A cancelled job cannot be changed.'}
      </Message>
    )
  }
  return <EditForm key={job.id} job={job} />
}
