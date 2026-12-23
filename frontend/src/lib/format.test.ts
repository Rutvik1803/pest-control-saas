import { describe, expect, it } from 'vitest'

import { count, formatDateTime, formatLongDate, formatMomentDate, formatRupees, formatShortDate, formatWeekdayDate, warrantyTimeLeft } from './format'

describe('rupees', () => {
  it.each([
    ['0', '₹0.00'],
    ['0.00', '₹0.00'],
    ['5', '₹5.00'],
    ['5.5', '₹5.50'],
    ['999.99', '₹999.99'],
    ['1000', '₹1,000.00'],
    ['12345', '₹12,345.00'],
    ['100000', '₹1,00,000.00'],
    ['123456.50', '₹1,23,456.50'],
    ['1234567.89', '₹12,34,567.89'],
    ['12345678.9', '₹1,23,45,678.90'],
    ['9999999999.99', '₹9,99,99,99,999.99'],
    ['-1500.5', '-₹1,500.50'],
    ['007', '₹7.00'],
  ])('%s is %s', (input, shown) => {
    expect(formatRupees(input)).toBe(shown)
  })

  it('keeps every digit it is given, without rounding or going through floating point', () => {
    // 9007199254740993 is beyond what a float can hold exactly (it would become ...992). Grouping: last three, then pairs.
    expect(formatRupees('9007199254740993.01')).toBe('₹9,00,71,99,25,47,40,993.01')
    expect(formatRupees('0.001')).toBe('₹0.001')
  })

  it.each(['', 'abc', '1,000', '12.3.4', '1e5', '₹5', 'NaN', 'Infinity', '--5'])('shows a dash, not a made-up number, for %j', (bad) => {
    expect(formatRupees(bad)).toBe('—')
  })
})

describe('dates', () => {
  it('writes a calendar date in full, on the right day', () => {
    expect(formatLongDate('2026-12-21')).toBe('Monday, 21 December 2026')
    expect(formatLongDate('2026-01-01')).toBe('Thursday, 1 January 2026')
    expect(formatLongDate('2028-02-29')).toBe('Tuesday, 29 February 2028')
  })
  it('does not shift the day because of the viewer\'s time zone', () => {
    // 21 December stays 21 December whether the phone is in Mumbai or Los Angeles.
    expect(formatLongDate('2026-12-21')).toContain('21 December')
  })
  it('returns what it was given when it is not a real date', () => {
    expect(formatLongDate('2026-02-30')).toBe('2026-02-30')
    expect(formatLongDate('21/12/2026')).toBe('21/12/2026')
    expect(formatLongDate('')).toBe('')
  })
})

describe('counting words', () => {
  it('uses the singular for exactly one', () => {
    expect(count(0, 'job')).toBe('0 jobs')
    expect(count(1, 'job')).toBe('1 job')
    expect(count(2, 'job')).toBe('2 jobs')
    expect(count(1, 'warranty', 'warranties')).toBe('1 warranty')
    expect(count(2, 'warranty', 'warranties')).toBe('2 warranties')
  })
})

describe('short dates', () => {
  it('writes a calendar date briefly, on the right day', () => {
    expect(formatShortDate('2028-03-12')).toBe('12 Mar 2028')
    expect(formatShortDate('2026-12-01')).toBe('1 Dec 2026')
    expect(formatShortDate('2028-02-29')).toBe('29 Feb 2028')
  })
  it('returns what it was given when it is not a real date', () => {
    expect(formatShortDate('2026-02-30')).toBe('2026-02-30')
    expect(formatShortDate('')).toBe('')
    expect(formatShortDate('12/03/2028')).toBe('12/03/2028')
  })
})

describe('warranty time left', () => {
  it.each([
    [420, '420 days left'], [2, '2 days left'], [1, '1 day left'], [0, 'ends today'], [-1, 'ended 1 day ago'], [-30, 'ended 30 days ago'],
  ])('%i is "%s"', (days, words) => {
    expect(warrantyTimeLeft(days)).toBe(words)
  })
})

describe('weekday dates for lists', () => {
  it('writes the weekday and day briefly, on the right day', () => {
    expect(formatWeekdayDate('2026-12-22')).toBe('Tue, 22 Dec')
    expect(formatWeekdayDate('2027-01-01')).toBe('Fri, 1 Jan')
  })
  it('returns what it was given when it is not a real date', () => {
    expect(formatWeekdayDate('2026-02-30')).toBe('2026-02-30')
    expect(formatWeekdayDate('')).toBe('')
  })
})

describe('formatMomentDate', () => {
  it('shows the date of a moment in words', () => {
    expect(formatMomentDate('2026-12-21T10:00:00Z')).toBe('21 Dec 2026') // mid-day: the same date in every time zone that matters
  })
  it('shows what it was given, not "Invalid Date", when the text is not a moment', () => {
    expect(formatMomentDate('not a date')).toBe('not a date')
    expect(formatMomentDate('')).toBe('')
  })
})

describe('formatDateTime', () => {
  it('shows the date and the time of day, in words', () => {
    expect(formatDateTime('2026-12-22T10:15:00Z')).toMatch(/^2[23] Dec 2026, \d{1,2}:\d{2}\s?(am|pm)$/i)
  })
  it('shows what it was given when it is not a moment, never "Invalid Date"', () => {
    expect(formatDateTime('not a date')).toBe('not a date')
    expect(formatDateTime('')).toBe('')
  })
})
