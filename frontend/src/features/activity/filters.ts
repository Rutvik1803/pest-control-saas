import { isKnownAction } from './actions'
import type { AuditFilters } from './api'
import { parseId } from '@/lib/ids'

export const NO_FILTERS: AuditFilters = { action: '', userId: null, dateFrom: '', dateTo: '' }

/** A real calendar date written as 2026-12-22, or null. (Not just the right shape: 2026-02-31 is refused.) */
export function parseDay(raw: string | null): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  const d = new Date(`${raw}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : raw
}

/** Reads the filters from the address safely: anything unexpected is dropped instead of being sent to the server or failing. */
export function readFilters(params: URLSearchParams): AuditFilters {
  const action = params.get('action') ?? ''
  const user = params.get('user')
  return {
    action: isKnownAction(action) ? action : '',
    userId: user === null ? null : parseId(user),
    dateFrom: parseDay(params.get('from')) ?? '',
    dateTo: parseDay(params.get('to')) ?? '',
  }
}

/** Writes the filters back to the address, leaving out whatever is not set. */
export function writeFilters(filters: AuditFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.action) params.set('action', filters.action)
  if (filters.userId !== null) params.set('user', String(filters.userId))
  if (filters.dateFrom) params.set('from', filters.dateFrom)
  if (filters.dateTo) params.set('to', filters.dateTo)
  return params
}

/** In words, when the two dates cannot be used together. Dates are written 2026-12-22, so comparing the text compares the days. */
export function rangeProblem(from: string, to: string): string | null {
  return from && to && from > to ? 'The "from" day is after the "to" day.' : null
}

export const hasFilters = (f: AuditFilters): boolean => f.action !== '' || f.userId !== null || f.dateFrom !== '' || f.dateTo !== ''
