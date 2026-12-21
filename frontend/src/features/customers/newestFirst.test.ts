import { describe, expect, it } from 'vitest'

import type { JobSummary } from './api'
import { newestFirst } from './newestFirst'

const job = (id: number, scheduled_date: string | null): JobSummary => ({
  id, status: 'scheduled', scheduled_date, customer: { id: 1, name: 'A', phone: '9876543210', area: null }, technician: null,
  total_amount: '100.00', customer_confirmed: false, created_at: '2026-12-01T10:00:00Z',
})

describe('the order of a customer\'s visits', () => {
  it('puts the newest date first', () => {
    expect(newestFirst([job(1, '2026-01-05'), job(2, '2027-03-01'), job(3, '2026-11-20')]).map((j) => j.id)).toEqual([2, 3, 1])
  })
  it('puts jobs with no date yet (quotes) at the top, where they are easy to see', () => {
    expect(newestFirst([job(1, '2026-01-05'), job(2, null), job(3, '2027-03-01')]).map((j) => j.id)).toEqual([2, 3, 1])
  })
  it('puts the later-made job first when dates are equal, and does not change the list it was given', () => {
    const input = [job(1, '2026-05-05'), job(2, '2026-05-05')]
    expect(newestFirst(input).map((j) => j.id)).toEqual([2, 1])
    expect(input.map((j) => j.id)).toEqual([1, 2])
  })
  it('copes with an empty list', () => {
    expect(newestFirst([])).toEqual([])
  })
})
