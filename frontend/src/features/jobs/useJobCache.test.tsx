import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import type { Job } from './api'
import { useAfterJobChange } from './useJobCache'

const JOB = {
  id: 55, status: 'cancelled', scheduled_date: '2026-12-22', total_amount: '3000.00', customer_confirmed: false, created_at: '2026-12-21T10:00:00Z',
  customer: { id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' },
  items: [], technician_cut: null, notes: null, completion_notes: null, completed_at: null,
} as Job

function setup() {
  const client = new QueryClient()
  const keys = {
    job: ['job', 55], list: ['jobs', { status: 'scheduled' }], home: ['overview'], theirs: ['customer', 7, 'jobs'], someoneElses: ['customer', 8, 'jobs'], prices: ['services'],
  } as const
  for (const key of Object.values(keys)) client.setQueryData(key, key[0] === 'job' ? { ...JOB, status: 'scheduled' } : [])
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useAfterJobChange(), { wrapper })
  const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
  return { client, keys, after: result.current, stale }
}

describe('after a job changes', () => {
  it('shows the new version of that job at once', () => {
    const { client, keys, after } = setup()
    after(JOB)
    expect(client.getQueryData(keys.job)).toEqual(JOB)
  })
  it('marks the job lists, Home and that customer\'s visits as out of date', () => {
    const { keys, after, stale } = setup()
    after(JOB)
    expect(stale(keys.list)).toBe(true)
    expect(stale(keys.home)).toBe(true)
    expect(stale(keys.theirs)).toBe(true)
  })
  it('leaves everything else alone', () => {
    const { keys, after, stale } = setup()
    after(JOB)
    expect(stale(keys.someoneElses)).toBe(false)
    expect(stale(keys.prices)).toBe(false)
  })
})
