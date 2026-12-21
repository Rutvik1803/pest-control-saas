import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { ApiError } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Customer } from '@/features/customers/api'
import { isErased } from '@/features/customers/erased'
import { useCustomer } from '@/features/customers/useCustomer'
import { useBusinessToday } from '@/features/overview/useToday'
import { listServices } from '@/features/prices/api'
import { LineEditor } from '@/features/quote/LineEditor'
import { PriceCard } from '@/features/quote/PriceCard'
import { useLivePrice, useQuoteLines } from '@/features/quote/useQuoteLines'
import { listTechnicians } from '@/features/team/api'
import { parseId } from '@/lib/ids'
import { formatLongDate } from '@/lib/format'
import { addDays } from '@/lib/dates'
import { usePageTitle } from '@/lib/usePageTitle'

import { createJob } from './api'
import { CustomerPicker } from './CustomerPicker'
import { DATE_MESSAGES, dateProblem, linesFromHandoff, MAX_DAYS_AHEAD, outcome } from './jobInput'

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

type FieldErrors = { customer?: string; lines?: string; technician?: string; date?: string; notes?: string; general?: string }

/** Turns what the server said into a message in the right place. */
function describe(error: unknown): FieldErrors {
  if (!(error instanceof ApiError)) return { general: 'Something went wrong. Please try again.' }
  if (error.status === 401) return {}
  const fields = error.fieldErrors
  if (fields['scheduled_date']) return { date: fields['scheduled_date'] }
  if (fields['notes']) return { notes: fields['notes'] }
  if (error.status === 404 && /customer/i.test(error.message)) return { customer: error.message }
  if (error.status === 409 && /customer/i.test(error.message)) return { customer: error.message } // an erased customer
  if (error.status === 404 && /technician/i.test(error.message)) return { technician: error.message }
  if (/date/i.test(error.message) && (error.status === 422 || error.status === 400)) return { date: error.message }
  return { general: error.message }
}

export function NewJobPage() {
  usePageTitle('New job')
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()

  const urlCustomerId = parseId(searchParams.get('customer') ?? undefined)
  const fromUrl = useCustomer(urlCustomerId)
  const [picked, setPicked] = useState<Customer | null | undefined>(undefined) // undefined: nothing chosen by hand yet
  const customer = picked !== undefined ? picked : fromUrl.data && !isErased(fromUrl.data) ? fromUrl.data : null

  const handoff = useMemo(() => linesFromHandoff(location.state), [location.state])
  const { lines, change, add, remove } = useQuoteLines(handoff)
  const [technicianId, setTechnicianId] = useState('')
  const [date, setDate] = useState('')
  const [notes, setNotes] = useState('')
  const [tried, setTried] = useState(false)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})

  const services = useQuery({ queryKey: ['services', { includeInactive: false }], queryFn: ({ signal }) => listServices({ includeInactive: false, signal }), staleTime: 30_000 })
  const technicians = useQuery({ queryKey: ['technicians'], queryFn: ({ signal }) => listTechnicians(signal), staleTime: 60_000 })
  const today = useBusinessToday()
  const price = useLivePrice(lines, services.data, '')

  // What is wrong right now. Shown only after the first attempt to save, except the date, which is checked as it is chosen.
  const dateIssue = dateProblem(date, today)
  const problems: FieldErrors = {
    ...(customer ? {} : { customer: 'Choose the customer.' }),
    ...(price.request ? {} : { lines: 'Choose a service and type the square feet for every service.' }),
    ...(dateIssue ? { date: DATE_MESSAGES[dateIssue] } : {}),
    ...(notes.length > 2000 ? { notes: 'Use at most 2000 characters.' } : CONTROL.test(notes) ? { notes: 'That contains a character that cannot be saved.' } : {}),
  }
  const shown: FieldErrors = { ...(tried ? problems : { ...(problems.date ? { date: problems.date } : {}) }), ...serverErrors }
  const result = outcome(technicianId, date)
  const technicianName = technicians.data?.find((t) => String(t.id) === technicianId)?.name

  const save = useMutation({
    mutationFn: () =>
      createJob({
        customer_id: (customer as Customer).id,
        lines: (price.request as NonNullable<typeof price.request>).lines,
        ...(technicianId ? { technician_id: Number(technicianId) } : {}),
        ...(date ? { scheduled_date: date } : {}),
        ...(notes.trim() ? { notes } : {}),
      }),
    onSuccess: (job) => {
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      void queryClient.invalidateQueries({ queryKey: ['customer', job.customer.id, 'jobs'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      navigate(`/jobs/${job.id}`, { state: { created: true } })
    },
    onError: (error) => setServerErrors(describe(error)),
  })

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setTried(true)
    setServerErrors({})
    if (Object.keys(problems).length > 0 || save.isPending) return
    save.mutate()
  }

  const dateBounds = today ? { min: today, max: addDays(today, MAX_DAYS_AHEAD) ?? undefined } : {}

  return (
    <>
      <PageHeader title="New job" description="Choose the customer and the work. Add a technician and a date to schedule it." />
      <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
        {shown.general ? (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
            {shown.general}
          </p>
        ) : null}

        <CustomerPicker value={customer} onChange={(c) => setPicked(c)} error={shown.customer} />

        <section aria-labelledby="work-heading" className="flex flex-col gap-4">
          <h2 id="work-heading" className="text-lg font-semibold">
            The work
          </h2>
          {services.isPending ? (
            <p role="status" className="text-base text-muted-foreground">
              Loading the price list…
            </p>
          ) : services.isError ? (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive-soft p-4">
              <p className="text-base font-medium text-destructive">{services.error.message}</p>
              <Button type="button" onClick={() => void services.refetch()}>
                Try again
              </Button>
            </div>
          ) : services.data.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-base">
              The price list is empty, so there is nothing to book yet. <Link to="/prices" className="font-medium text-primary underline underline-offset-4">See the price list</Link>
            </p>
          ) : (
            <LineEditor lines={lines} services={services.data} onChange={change} onAdd={add} onRemove={remove} />
          )}
          {shown.lines ? (
            <p role="alert" className="text-base text-destructive">
              {shown.lines}
            </p>
          ) : null}
          {price.showing && price.quote.data ? <PriceCard quote={price.quote.data} showPay={false} stale={price.stale} /> : null}
          {price.quote.isError && price.wanted !== null ? (
            <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
              {price.quote.error.message}
            </p>
          ) : null}
        </section>

        <section aria-labelledby="schedule-heading" className="flex flex-col gap-4">
          <h2 id="schedule-heading" className="text-lg font-semibold">
            Who and when (optional)
          </h2>
          <div className="flex flex-col gap-2">
            <Label htmlFor="technician">Technician</Label>
            <Select id="technician" value={technicianId} onChange={(event) => setTechnicianId(event.target.value)} aria-describedby={shown.technician ? 'technician-error' : undefined} aria-invalid={shown.technician ? true : undefined}>
              <option value="">No technician yet</option>
              {(technicians.data ?? []).map((tech) => (
                <option key={tech.id} value={String(tech.id)}>
                  {tech.name}
                </option>
              ))}
            </Select>
            {shown.technician ? (
              <p id="technician-error" className="text-base text-destructive">
                {shown.technician}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="date">Date of the visit</Label>
            <Input id="date" type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-describedby={shown.date ? 'date-error' : undefined} aria-invalid={shown.date ? true : undefined} {...dateBounds} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={!today} onClick={() => today && setDate(today)}>
                Today
              </Button>
              <Button type="button" variant="outline" disabled={!today} onClick={() => today && setDate(addDays(today, 1) ?? '')}>
                Tomorrow
              </Button>
              {date ? (
                <Button type="button" variant="ghost" onClick={() => setDate('')}>
                  Clear date
                </Button>
              ) : null}
            </div>
            {shown.date ? (
              <p id="date-error" className="text-base text-destructive">
                {shown.date}
              </p>
            ) : null}
          </div>
          <p role="status" className="rounded-lg bg-muted p-3 text-base">
            {result === 'scheduled'
              ? `This will be scheduled for ${formatLongDate(date)} with ${technicianName ?? 'the technician'}. A WhatsApp confirmation reminder is prepared for the day before.`
              : technicianId !== '' || date !== ''
                ? 'Choose both a technician and a date to schedule it. With only one, it is saved as a quote.'
                : 'With no technician or date, it is saved as a quote. You can schedule it later.'}
          </p>
        </section>

        <div className="flex flex-col gap-2">
          <Label htmlFor="notes">Notes for the technician (optional)</Label>
          <Textarea id="notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} aria-describedby={shown.notes ? 'notes-error' : 'notes-hint'} aria-invalid={shown.notes ? true : undefined} />
          <p id="notes-hint" className="text-base text-muted-foreground">
            The technician can read these, so keep prices and private details out.
          </p>
          {shown.notes ? (
            <p id="notes-error" className="text-base text-destructive">
              {shown.notes}
            </p>
          ) : null}
        </div>

        <Button type="submit" size="lg" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : result === 'scheduled' ? 'Schedule job' : 'Save as quote'}
        </Button>
        <Button asChild variant="ghost" size="lg">
          <Link to={customer ? `/customers/${customer.id}` : '/jobs'}>Cancel</Link>
        </Button>
      </form>
    </>
  )
}
