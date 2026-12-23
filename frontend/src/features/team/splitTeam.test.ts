import { describe, expect, it } from 'vitest'

import type { TeamMember } from './api'
import { splitTeam } from './splitTeam'

const member = (id: number, is_active: boolean): TeamMember => ({ id, name: `P${id}`, phone: '9', role: 'staff', is_active, job_cut: '0.00', created_at: '2026-01-01T00:00:00Z' })

describe('splitTeam', () => {
  it('puts people whose access is off in their own group and keeps the order', () => {
    const { active, off } = splitTeam([member(1, true), member(2, false), member(3, true), member(4, false)])
    expect(active.map((m) => m.id)).toEqual([1, 3])
    expect(off.map((m) => m.id)).toEqual([2, 4])
  })
  it('handles nobody, and everybody on or off', () => {
    expect(splitTeam([])).toEqual({ active: [], off: [] })
    expect(splitTeam([member(1, false)]).active).toEqual([])
    expect(splitTeam([member(1, true)]).off).toEqual([])
  })
})
