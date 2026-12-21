import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import type { Service } from '@/features/prices/api'
import { useDebouncedValue } from '@/lib/useDebouncedValue'

import { calculateQuote } from './api'
import { buildQuoteRequest, MAX_LINES, type QuoteLineInput } from './quoteInput'

let lastKey = 0
/** A key that is unique for the life of the page, so a removed line never hands its key to a new one. */
const newKey = () => ++lastKey

/** The services-and-areas being typed, with the ways to change them. Shared by the calculator and by "new job". */
export function useQuoteLines(initial: Omit<QuoteLineInput, 'key'>[] = []) {
  const make = (line: Omit<QuoteLineInput, 'key'> = { serviceId: '', area: '' }): QuoteLineInput => ({ ...line, key: newKey() })
  const [lines, setLines] = useState<QuoteLineInput[]>(() => (initial.length > 0 ? initial.map((l) => make(l)) : [make()]))

  const change = useCallback((key: number, patch: Partial<QuoteLineInput>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }, [])
  const add = useCallback(() => setLines((current) => (current.length >= MAX_LINES ? current : [...current, { key: newKey(), serviceId: '', area: '' }])), [])
  const remove = useCallback((key: number) => setLines((current) => (current.length > 1 ? current.filter((l) => l.key !== key) : current)), [])
  return { lines, change, add, remove }
}

/**
 * The price for what is typed, worked out by the server (the only place prices are calculated).
 * Nothing is asked until every line is complete and valid; the request waits for typing to pause; a slow old answer
 * is cancelled; the last price stays on screen, marked as updating, until the next arrives.
 */
export function useLivePrice(lines: QuoteLineInput[], services: Service[] | undefined, technicianId: string) {
  const serviceIds = useMemo(() => new Set((services ?? []).map((s) => String(s.id))), [services])
  const request = useMemo(() => buildQuoteRequest(lines, serviceIds, technicianId), [lines, serviceIds, technicianId])
  const wanted = request ? JSON.stringify(request) : null
  const settled = useDebouncedValue(wanted, 400)
  const quote = useQuery({
    queryKey: ['quote', settled],
    queryFn: ({ signal }) => calculateQuote(JSON.parse(settled as string), signal),
    enabled: settled !== null && wanted !== null,
    placeholderData: keepPreviousData,
    staleTime: 0,
  })
  const showing = wanted !== null && quote.data !== undefined
  // A price is "current" only if it was worked out for exactly what is on screen now.
  const stale = showing && (settled !== wanted || quote.isPlaceholderData || quote.isFetching)
  return { request, wanted, quote, showing, stale }
}
