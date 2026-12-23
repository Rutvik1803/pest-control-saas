import { describe, expect, it } from 'vitest'

import { hasFilters, NO_FILTERS, parseDay, rangeProblem, readFilters, writeFilters } from './filters'

describe('parseDay', () => {
  it('accepts a real calendar day', () => {
    for (const ok of ['2026-12-22', '2024-02-29', '2026-01-01']) expect(parseDay(ok), ok).toBe(ok)
  })
  it('refuses anything else, including days that do not exist', () => {
    for (const bad of [null, '', '2026-02-31', '2026-13-01', '2026-00-10', '2025-02-29', '22-12-2026', '2026-12-2', '2026-12-22T00:00', ' 2026-12-22', '2026/12/22', '<script>', '2026-12-22&x=1']) expect(parseDay(bad), String(bad)).toBeNull()
  })
})

describe('reading the filters from the address', () => {
  it('reads every filter', () => {
    expect(readFilters(new URLSearchParams('action=invoice_paid&user=3&from=2026-12-01&to=2026-12-22'))).toEqual({ action: 'invoice_paid', userId: 3, dateFrom: '2026-12-01', dateTo: '2026-12-22' })
  })
  it('an empty address is no filter', () => {
    expect(readFilters(new URLSearchParams())).toEqual(NO_FILTERS)
  })
  it('drops an action this screen does not know, so odd text is never sent to the server', () => {
    for (const odd of ['nonsense', 'INVOICE_PAID', "x' OR 1=1 --", '<script>', 'invoice_paid ']) expect(readFilters(new URLSearchParams({ action: odd })).action, odd).toBe('')
  })
  it('drops a person that is not a plain number, and dates that are not days', () => {
    expect(readFilters(new URLSearchParams('user=abc&from=yesterday&to=2026-02-31'))).toEqual(NO_FILTERS)
    expect(readFilters(new URLSearchParams('user=0')).userId).toBeNull()
    expect(readFilters(new URLSearchParams('user=-3')).userId).toBeNull()
    expect(readFilters(new URLSearchParams('user=3abc')).userId).toBeNull()
  })
})

describe('writing the filters to the address', () => {
  it('writes only what is set', () => {
    expect(writeFilters(NO_FILTERS).toString()).toBe('')
    expect(writeFilters({ ...NO_FILTERS, action: 'login_failed' }).toString()).toBe('action=login_failed')
    expect(writeFilters({ action: 'job_created', userId: 5, dateFrom: '2026-12-01', dateTo: '2026-12-22' }).toString()).toBe('action=job_created&user=5&from=2026-12-01&to=2026-12-22')
  })
  it('survives a round trip', () => {
    const f = { action: 'invoice_paid', userId: 3, dateFrom: '2026-12-01', dateTo: '' }
    expect(readFilters(writeFilters(f))).toEqual(f)
  })
})

describe('rangeProblem', () => {
  it('only complains when the first day is after the last', () => {
    expect(rangeProblem('2026-12-22', '2026-12-01')).toMatch(/after/)
    expect(rangeProblem('2026-12-01', '2026-12-22')).toBeNull()
    expect(rangeProblem('2026-12-22', '2026-12-22')).toBeNull() // the same day is fine
    expect(rangeProblem('', '2026-12-01')).toBeNull()
    expect(rangeProblem('2026-12-22', '')).toBeNull()
  })
})

describe('hasFilters', () => {
  it('is true when anything is set', () => {
    expect(hasFilters(NO_FILTERS)).toBe(false)
    expect(hasFilters({ ...NO_FILTERS, userId: 3 })).toBe(true)
    expect(hasFilters({ ...NO_FILTERS, dateTo: '2026-12-01' })).toBe(true)
    expect(hasFilters({ ...NO_FILTERS, action: 'login_failed' })).toBe(true)
  })
})
