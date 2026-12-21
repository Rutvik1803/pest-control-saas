import { addDays, isRealDate } from '@/lib/dates'
import { parseId } from '@/lib/ids'

import type { JobFilters } from './api'

/** The ways of looking at jobs. Each is just a combination of the server's own filters. */
export const VIEWS = ['today', 'tomorrow', 'overdue', 'confirm', 'quotes', 'day'] as const
export type View = (typeof VIEWS)[number]

export const VIEW_LABELS: Record<View, string> = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  overdue: 'Overdue',
  confirm: 'To confirm',
  quotes: 'Quotes',
  day: 'Pick a day',
}

/** What each view means, in a sentence, for people (and screen readers). */
export const VIEW_HELP: Record<View, string> = {
  today: 'Visits booked for today that are not finished.',
  tomorrow: 'Visits booked for tomorrow.',
  overdue: 'Visits booked for an earlier day that were never finished or cancelled.',
  confirm: "Tomorrow's visits the customer has not confirmed yet: the ones to phone.",
  quotes: 'Quotes that are not scheduled yet.',
  day: 'Every job on one day, whatever its state. Good for seeing who is free.',
}

export const EMPTY_TEXT: Record<View, string> = {
  today: 'No visits today.',
  tomorrow: 'No visits tomorrow.',
  overdue: 'Nothing is overdue.',
  confirm: 'Every visit tomorrow is confirmed.',
  quotes: 'No open quotes.',
  day: 'No jobs on that day.',
}

export type Choice = { view: View; date: string; technicianId: number | null }

/** Reads the address (?view=…&date=…&tech=…) safely: anything unexpected falls back to the default instead of failing. */
export function readChoice(params: URLSearchParams): Choice {
  const raw = params.get('view')
  const view = (VIEWS as readonly string[]).includes(raw ?? '') ? (raw as View) : 'today'
  const date = params.get('date') ?? ''
  return { view, date: isRealDate(date) ? date : '', technicianId: parseId(params.get('tech') ?? undefined) }
}

/** Writes a choice back to the address, leaving out whatever is at its default. */
export function writeChoice(choice: Choice): URLSearchParams {
  const params = new URLSearchParams()
  if (choice.view !== 'today') params.set('view', choice.view)
  if (choice.view === 'day' && choice.date) params.set('date', choice.date)
  if (choice.technicianId !== null) params.set('tech', String(choice.technicianId))
  return params
}

/**
 * The server filters for a choice, or null while they cannot be known yet: every view except Quotes needs the
 * BUSINESS's today (from the server), and "Pick a day" needs a day.
 */
export function filtersFor(choice: Choice, today: string | undefined): JobFilters | null {
  const technician = choice.technicianId === null ? {} : { technicianId: choice.technicianId }
  if (choice.view === 'quotes') return { status: 'quoted', ...technician }
  if (choice.view === 'day') return choice.date ? { dateFrom: choice.date, dateTo: choice.date, ...technician } : null
  if (!today) return null
  const tomorrow = addDays(today, 1)
  const yesterday = addDays(today, -1)
  if (!tomorrow || !yesterday) return null
  switch (choice.view) {
    case 'today':
      return { status: 'scheduled', dateFrom: today, dateTo: today, ...technician }
    case 'tomorrow':
      return { status: 'scheduled', dateFrom: tomorrow, dateTo: tomorrow, ...technician }
    case 'overdue':
      return { status: 'scheduled', dateTo: yesterday, ...technician }
    case 'confirm':
      return { status: 'scheduled', dateFrom: tomorrow, dateTo: tomorrow, confirmed: false, ...technician }
  }
}
