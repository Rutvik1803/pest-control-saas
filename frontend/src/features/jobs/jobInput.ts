import { addDays, isRealDate } from '@/lib/dates'

import type { QuoteLineInput } from '@/features/quote/quoteInput'

/** The server books a job from today up to a year (366 days) ahead. */
export const MAX_DAYS_AHEAD = 366

export type DateProblem = 'invalid' | 'past' | 'far'

/**
 * What is wrong with a chosen date, or null. `today` is the BUSINESS's today (from the server, in its own time zone),
 * or undefined if that is not known yet, in which case only the shape is checked and the server decides the rest.
 */
export function dateProblem(date: string, today: string | undefined): DateProblem | null {
  if (date === '') return null
  if (!isRealDate(date)) return 'invalid'
  if (!today) return null
  if (date < today) return 'past'
  const last = addDays(today, MAX_DAYS_AHEAD)
  if (last && date > last) return 'far'
  return null
}

export const DATE_MESSAGES: Record<DateProblem, string> = {
  invalid: 'Choose a real date.',
  past: 'The date cannot be in the past.',
  far: 'The date cannot be more than a year away.',
}

/** A job with BOTH a technician and a date is booked; with fewer it is only a quote. This mirrors the server's rule. */
export function outcome(technicianId: string, date: string): 'scheduled' | 'quote' {
  return technicianId !== '' && date !== '' ? 'scheduled' : 'quote'
}

/** "1200.00" -> "1200" for typing back into a box; "850.50" stays "850.50". */
export function plainAmount(serverAmount: string): string {
  return serverAmount.replace(/\.00$/, '')
}

/**
 * The lines handed over from the quote calculator, read defensively: navigation state is only ever a hint, so anything
 * that is not exactly the expected shape is ignored (the form just starts empty).
 */
export function linesFromHandoff(state: unknown): Omit<QuoteLineInput, 'key'>[] {
  if (typeof state !== 'object' || state === null || !('lines' in state) || !Array.isArray(state.lines)) return []
  const lines: Omit<QuoteLineInput, 'key'>[] = []
  for (const raw of state.lines.slice(0, 20)) {
    if (typeof raw !== 'object' || raw === null) return []
    const { service_id: id, area_sqft: area } = raw as Record<string, unknown>
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || typeof area !== 'string' || !/^\d{1,8}(\.\d{1,2})?$/.test(area)) return []
    lines.push({ serviceId: String(id), area: plainAmount(area) })
  }
  return lines
}
