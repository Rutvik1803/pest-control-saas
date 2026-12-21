import { describe, expect, it } from 'vitest'

import { filtersFor, readChoice, VIEWS, writeChoice, type Choice } from './jobViews'

const TODAY = '2026-12-21'
const choice = (over: Partial<Choice> = {}): Choice => ({ view: 'today', date: '', technicianId: null, ...over })
const read = (query: string) => readChoice(new URLSearchParams(query))

describe('what each view asks the server for', () => {
  it('Today is the scheduled visits of the business\'s today', () => {
    expect(filtersFor(choice(), TODAY)).toEqual({ status: 'scheduled', dateFrom: TODAY, dateTo: TODAY })
  })
  it('Tomorrow is the next calendar day, including across a month and year end', () => {
    expect(filtersFor(choice({ view: 'tomorrow' }), TODAY)).toEqual({ status: 'scheduled', dateFrom: '2026-12-22', dateTo: '2026-12-22' })
    expect(filtersFor(choice({ view: 'tomorrow' }), '2026-12-31')).toMatchObject({ dateFrom: '2027-01-01' })
  })
  it('Overdue is scheduled visits up to YESTERDAY (today is not overdue yet)', () => {
    expect(filtersFor(choice({ view: 'overdue' }), TODAY)).toEqual({ status: 'scheduled', dateTo: '2026-12-20' })
    expect(filtersFor(choice({ view: 'overdue' }), '2027-01-01')).toMatchObject({ dateTo: '2026-12-31' })
  })
  it('To confirm is tomorrow\'s scheduled visits the customer has not confirmed (the same count the Home screen shows)', () => {
    expect(filtersFor(choice({ view: 'confirm' }), TODAY)).toEqual({ status: 'scheduled', dateFrom: '2026-12-22', dateTo: '2026-12-22', confirmed: false })
  })
  it('Quotes need no date at all', () => {
    expect(filtersFor(choice({ view: 'quotes' }), undefined)).toEqual({ status: 'quoted' })
  })
  it('Pick a day shows every job of that day, whatever its state', () => {
    expect(filtersFor(choice({ view: 'day', date: '2026-12-30' }), undefined)).toEqual({ dateFrom: '2026-12-30', dateTo: '2026-12-30' })
  })
  it('waits (null) while the business\'s today is not known, or no day was picked', () => {
    for (const view of ['today', 'tomorrow', 'overdue', 'confirm'] as const) expect(filtersFor(choice({ view }), undefined), view).toBeNull()
    expect(filtersFor(choice({ view: 'day' }), TODAY)).toBeNull()
  })
  it('adds the technician to every view', () => {
    for (const view of VIEWS) {
      const f = filtersFor(choice({ view, date: '2026-12-30', technicianId: 5 }), TODAY)
      expect(f, view).toMatchObject({ technicianId: 5 })
    }
  })
})

describe('reading the address', () => {
  it('starts on Today with nothing else when the address says nothing', () => {
    expect(read('')).toEqual({ view: 'today', date: '', technicianId: null })
  })
  it('reads a view, a day and a technician', () => {
    expect(read('view=day&date=2026-12-30&tech=3')).toEqual({ view: 'day', date: '2026-12-30', technicianId: 3 })
  })
  it.each(['view=nonsense', 'view=', 'view=TODAY', 'view=__proto__', 'view=today%00'])('falls back to Today for %s', (q) => {
    expect(read(q).view).toBe('today')
  })
  it.each(['date=2026-02-30', 'date=tomorrow', 'date=21/12/2026', "date='; DROP TABLE jobs; --"])('ignores a bad day: %s', (q) => {
    expect(read(`view=day&${q}`).date).toBe('')
  })
  it.each(['tech=abc', 'tech=0', 'tech=-1', 'tech=1e5', 'tech=99999999999999999999'])('ignores a bad technician: %s', (q) => {
    expect(read(q).technicianId).toBeNull()
  })
})

describe('writing the address', () => {
  it('leaves out whatever is at its default, so the address stays clean', () => {
    expect(writeChoice(choice()).toString()).toBe('')
    expect(writeChoice(choice({ view: 'overdue' })).toString()).toBe('view=overdue')
    expect(writeChoice(choice({ technicianId: 3 })).toString()).toBe('tech=3')
  })
  it('keeps the day only for the Pick a day view', () => {
    expect(writeChoice(choice({ view: 'day', date: '2026-12-30' })).toString()).toBe('view=day&date=2026-12-30')
    expect(writeChoice(choice({ view: 'tomorrow', date: '2026-12-30' })).toString()).toBe('view=tomorrow')
  })
  it('round-trips every choice', () => {
    for (const view of VIEWS) {
      const c = choice({ view, date: view === 'day' ? '2026-12-30' : '', technicianId: 4 })
      expect(readChoice(writeChoice(c))).toEqual(c)
    }
  })
})
