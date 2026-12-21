import { describe, expect, it } from 'vitest'

import { addDays, isRealDate } from './dates'

describe('calendar dates', () => {
  it.each(['2026-12-21', '2028-02-29', '2026-01-01', '2026-12-31'])('%s is a real date', (d) => {
    expect(isRealDate(d)).toBe(true)
  })
  it.each(['2026-02-29', '2027-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '26-12-21', '2026-1-1', '21/12/2026', '', 'tomorrow', '2026-12-21T00:00'])('%j is not', (d) => {
    expect(isRealDate(d)).toBe(false)
  })
  it('adds days across month and year ends and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-12-21', 366)).toBe('2027-12-22')
    expect(addDays('2026-12-21', 0)).toBe('2026-12-21')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('gives nothing for a date that is not real', () => {
    expect(addDays('2026-02-30', 1)).toBeNull()
    expect(addDays('nope', 1)).toBeNull()
  })
})
