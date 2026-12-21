import { describe, expect, it } from 'vitest'

import type { Job } from './api'
import { buildJobPatch } from './buildJobPatch'

const job = (over: Partial<Job> = {}): Job =>
  ({ id: 5, status: 'scheduled', scheduled_date: '2026-12-22', technician: { id: 3, name: 'Imran' }, notes: 'Ring twice', ...over }) as Job
const same = { technicianId: '3', date: '2026-12-22', notes: 'Ring twice' }

describe('what a job edit sends', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildJobPatch(job(), same)).toEqual({})
  })
  it('sends only the technician when only the technician changed', () => {
    expect(buildJobPatch(job(), { ...same, technicianId: '5' })).toEqual({ technician_id: 5 })
  })
  it('sends only the date when only the date changed', () => {
    expect(buildJobPatch(job(), { ...same, date: '2026-12-30' })).toEqual({ scheduled_date: '2026-12-30' })
  })
  it('sends several changes together', () => {
    expect(buildJobPatch(job(), { technicianId: '5', date: '2026-12-30', notes: 'New' })).toEqual({ technician_id: 5, scheduled_date: '2026-12-30', notes: 'New' })
  })
  it('never sends an empty technician or date (the server refuses to clear them)', () => {
    expect(buildJobPatch(job(), { ...same, technicianId: '', date: '' })).toEqual({})
  })
  it('schedules a quote: a technician and a date together', () => {
    const quote = job({ status: 'quoted', scheduled_date: null, technician: null, notes: null })
    expect(buildJobPatch(quote, { technicianId: '3', date: '2026-12-25', notes: '' })).toEqual({ technician_id: 3, scheduled_date: '2026-12-25' })
  })
  it('sends the notes trimmed, and null when they were emptied', () => {
    expect(buildJobPatch(job(), { ...same, notes: '  Call first  ' })).toEqual({ notes: 'Call first' })
    expect(buildJobPatch(job(), { ...same, notes: '   ' })).toEqual({ notes: null })
  })
  it('does not call stray spaces a change, nor empty-to-empty', () => {
    expect(buildJobPatch(job(), { ...same, notes: ' Ring twice ' })).toEqual({})
    expect(buildJobPatch(job({ notes: null }), { ...same, notes: '' })).toEqual({})
  })
})
