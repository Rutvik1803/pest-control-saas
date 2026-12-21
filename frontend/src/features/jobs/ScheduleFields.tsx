import { Select } from '@/components/Select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Technician } from '@/features/team/api'
import { addDays } from '@/lib/dates'
import { formatLongDate } from '@/lib/format'

import { MAX_DAYS_AHEAD, outcome } from './jobInput'

type Props = {
  technicians: Technician[] | undefined
  technicianId: string
  onTechnicianChange: (id: string) => void
  date: string
  onDateChange: (date: string) => void
  /** The BUSINESS's today, from the server (undefined until it arrives). */
  today: string | undefined
  errors: { technician?: string | undefined; date?: string | undefined }
  /** A technician, once chosen, can be changed but never taken away: the server refuses to clear one. */
  allowNoTechnician: boolean
  /** The same for a date. */
  allowClearDate: boolean
}

/** The technician and the date of a visit: the same fields when making a job and when changing one. */
export function ScheduleFields({ technicians, technicianId, onTechnicianChange, date, onDateChange, today, errors, allowNoTechnician, allowClearDate }: Props) {
  const bounds = today ? { min: today, max: addDays(today, MAX_DAYS_AHEAD) ?? undefined } : {}
  return (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor="technician">Technician</Label>
        <Select id="technician" value={technicianId} onChange={(event) => onTechnicianChange(event.target.value)} aria-describedby={errors.technician ? 'technician-error' : undefined} aria-invalid={errors.technician ? true : undefined}>
          {allowNoTechnician ? <option value="">No technician yet</option> : null}
          {(technicians ?? []).map((tech) => (
            <option key={tech.id} value={String(tech.id)}>
              {tech.name}
            </option>
          ))}
        </Select>
        {errors.technician ? (
          <p id="technician-error" className="text-base text-destructive">
            {errors.technician}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="date">Date of the visit</Label>
        <Input id="date" type="date" value={date} onChange={(event) => onDateChange(event.target.value)} aria-describedby={errors.date ? 'date-error' : undefined} aria-invalid={errors.date ? true : undefined} {...bounds} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!today} onClick={() => today && onDateChange(today)}>
            Today
          </Button>
          <Button type="button" variant="outline" disabled={!today} onClick={() => today && onDateChange(addDays(today, 1) ?? '')}>
            Tomorrow
          </Button>
          {date && allowClearDate ? (
            <Button type="button" variant="ghost" onClick={() => onDateChange('')}>
              Clear date
            </Button>
          ) : null}
        </div>
        {errors.date ? (
          <p id="date-error" className="text-base text-destructive">
            {errors.date}
          </p>
        ) : null}
      </div>
    </>
  )
}

/** One sentence saying what the chosen technician and date will do. */
export function OutcomeNote({ technicianId, date, technicianName, editing }: { technicianId: string; date: string; technicianName: string | undefined; editing: boolean }) {
  const result = outcome(technicianId, date)
  const text =
    result === 'scheduled'
      ? editing
        ? `Scheduled for ${formatLongDate(date)} with ${technicianName ?? 'the technician'}. If you move the date, the customer's confirmation is cleared and a new reminder is prepared. A new technician's current pay rate applies to this job.`
        : `This will be scheduled for ${formatLongDate(date)} with ${technicianName ?? 'the technician'}. A WhatsApp confirmation reminder is prepared for the day before.`
      : technicianId !== '' || date !== ''
        ? `Choose both a technician and a date to schedule it. With only one, it ${editing ? 'stays' : 'is saved as'} a quote.`
        : editing
          ? 'With no technician or date, this stays a quote.'
          : 'With no technician or date, it is saved as a quote. You can schedule it later.'
  return (
    <p role="status" className="rounded-lg bg-muted p-3 text-base">
      {text}
    </p>
  )
}
