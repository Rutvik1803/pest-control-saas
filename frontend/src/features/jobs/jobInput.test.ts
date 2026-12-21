import { describe, expect, it } from 'vitest'

import { dateProblem, linesFromHandoff, outcome, plainAmount } from './jobInput'

const TODAY = '2026-12-21'

describe('the date chosen for a job', () => {
  it('is fine when empty (not chosen), today, tomorrow, and up to 366 days ahead', () => {
    for (const ok of ['', '2026-12-21', '2026-12-22', '2027-12-22']) expect(dateProblem(ok, TODAY), ok).toBeNull()
  })
  it('is refused in the past', () => {
    expect(dateProblem('2026-12-20', TODAY)).toBe('past')
    expect(dateProblem('2025-12-21', TODAY)).toBe('past')
  })
  it('is refused more than a year ahead (the server limit: 366 days)', () => {
    expect(dateProblem('2027-12-23', TODAY)).toBe('far')
    expect(dateProblem('2030-01-01', TODAY)).toBe('far')
  })
  it('is refused when it is not a real date', () => {
    for (const bad of ['2026-02-30', 'tomorrow', '21/12/2026', '2026-13-01']) expect(dateProblem(bad, TODAY), bad).toBe('invalid')
  })
  it('checks only the shape while the business\'s today is not known yet (the server decides the rest)', () => {
    expect(dateProblem('2020-01-01', undefined)).toBeNull()
    expect(dateProblem('2020-02-30', undefined)).toBe('invalid')
  })
})

describe('what a job becomes', () => {
  it('is scheduled only with both a technician and a date, otherwise it is a quote', () => {
    expect(outcome('3', '2026-12-22')).toBe('scheduled')
    expect(outcome('3', '')).toBe('quote')
    expect(outcome('', '2026-12-22')).toBe('quote')
    expect(outcome('', '')).toBe('quote')
  })
})

describe('typing an area back from the server', () => {
  it.each([['1200.00', '1200'], ['850.50', '850.50'], ['0.05', '0.05'], ['10.00', '10']])('%s is %s', (server, typed) => {
    expect(plainAmount(server)).toBe(typed)
  })
})

describe('lines handed over from the calculator', () => {
  it('are read when they are exactly the expected shape', () => {
    expect(linesFromHandoff({ lines: [{ service_id: 1, area_sqft: '1200.00' }, { service_id: 2, area_sqft: '850.50' }] })).toEqual([
      { serviceId: '1', area: '1200' }, { serviceId: '2', area: '850.50' },
    ])
  })
  it.each([
    [undefined], [null], ['text'], [42], [{}], [{ lines: 'x' }], [{ lines: [null] }], [{ lines: [{}] }],
    [{ lines: [{ service_id: '1', area_sqft: '10' }] }], [{ lines: [{ service_id: 0, area_sqft: '10' }] }], [{ lines: [{ service_id: 1.5, area_sqft: '10' }] }],
    [{ lines: [{ service_id: 1, area_sqft: 10 }] }], [{ lines: [{ service_id: 1, area_sqft: '<script>' }] }], [{ lines: [{ service_id: 1, area_sqft: '1e9' }] }],
    [{ lines: [{ service_id: 1, area_sqft: '10' }, 'bad'] }],
  ])('start empty for anything else: %j', (state) => {
    expect(linesFromHandoff(state)).toEqual([])
  })
  it('never accepts more than 20 lines (extra ones are dropped, not trusted)', () => {
    const many = { lines: Array.from({ length: 30 }, () => ({ service_id: 1, area_sqft: '10' })) }
    expect(linesFromHandoff(many)).toHaveLength(20)
  })
})
