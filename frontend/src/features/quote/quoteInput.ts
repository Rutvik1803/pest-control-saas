import { fromHundredths, toHundredths } from '@/lib/decimal'

import type { QuoteRequest } from './api'

export type QuoteLineInput = { key: number; serviceId: string; area: string }

/** The same limits as the server: more than 0 and at most 50,000 square feet, 2 decimals. */
export const MAX_AREA_HUNDREDTHS = 5_000_000n
export const MAX_LINES = 20

export type AreaProblem = 'invalid' | 'zero' | 'too-big'

/** What is wrong with a typed area, or null if it is fine. An empty box is not "wrong", it is just not filled in yet. */
export function areaProblem(text: string): AreaProblem | null {
  if (text.trim() === '') return null
  const value = toHundredths(text)
  if (value === null) return 'invalid'
  if (value === 0n) return 'zero'
  if (value > MAX_AREA_HUNDREDTHS) return 'too-big'
  return null
}

export const AREA_MESSAGES: Record<AreaProblem, string> = {
  invalid: 'Enter the area in square feet, for example 1200 or 850.5 (no commas).',
  zero: 'The area must be more than 0.',
  'too-big': 'The area can be at most 50,000 square feet.',
}

/**
 * The request for the server, or null while any line is incomplete or wrong. A line is complete when a service
 * that is on the price list is chosen and the area is a valid amount. The price itself is never worked out here.
 */
export function buildQuoteRequest(lines: QuoteLineInput[], serviceIds: ReadonlySet<string>, technicianId: string): QuoteRequest | null {
  if (lines.length === 0 || lines.length > MAX_LINES) return null
  const out: QuoteRequest['lines'] = []
  for (const line of lines) {
    if (!serviceIds.has(line.serviceId) || line.area.trim() === '' || areaProblem(line.area) !== null) return null
    out.push({ service_id: Number(line.serviceId), area_sqft: fromHundredths(toHundredths(line.area) as bigint) })
  }
  return technicianId ? { lines: out, technician_id: Number(technicianId) } : { lines: out }
}

/** "1200.00" -> "1,200"; "850.50" stays "850.50". Only for showing the server's area back. */
export function showArea(serverArea: string): string {
  const [whole = '0', fraction = ''] = serverArea.split('.')
  const grouped = whole.replace(/\B(?=(\d{2})*\d{3}(?!\d))/g, ',')
  return /^0*$/.test(fraction) ? grouped : `${grouped}.${fraction}`
}
