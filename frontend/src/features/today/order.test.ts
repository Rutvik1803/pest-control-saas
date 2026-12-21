import { describe, expect, it } from 'vitest'

import type { MyJob } from './api'
import { inDayOrder } from './order'

const job = (id: number, status: MyJob['status']): MyJob => ({ id, status, scheduled_date: '2026-12-21', customer: { name: 'A', phone: '1', address: null, area: null }, items: [], notes: null, completion_notes: null, completed_at: null })

describe('inDayOrder', () => {
  it('puts the visits to do first and the finished ones after, each in the order given', () => {
    const { todo, done } = inDayOrder([job(1, 'completed'), job(2, 'scheduled'), job(3, 'completed'), job(4, 'scheduled')])
    expect(todo.map((j) => j.id)).toEqual([2, 4])
    expect(done.map((j) => j.id)).toEqual([1, 3])
  })
  it('never shows a quote or a cancelled job', () => {
    const { todo, done } = inDayOrder([job(1, 'quoted'), job(2, 'cancelled')])
    expect(todo).toEqual([])
    expect(done).toEqual([])
  })
  it('copes with nothing', () => {
    expect(inDayOrder([])).toEqual({ todo: [], done: [] })
  })
})
