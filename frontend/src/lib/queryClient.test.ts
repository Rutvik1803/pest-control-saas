import { describe, expect, it } from 'vitest'

import { ApiError } from '@/api/client'

import { createQueryClient, shouldRetry } from './queryClient'

describe('when a failed request is tried again', () => {
  it('retries no-connection and server trouble, but only twice', () => {
    expect(shouldRetry(0, new ApiError(0, 'offline'))).toBe(true)
    expect(shouldRetry(1, new ApiError(503, 'busy'))).toBe(true)
    expect(shouldRetry(2, new ApiError(503, 'busy'))).toBe(false)
  })
  it.each([400, 401, 403, 404, 409, 422, 429])('never retries a %i: asking again will not change the answer', (status) => {
    expect(shouldRetry(0, new ApiError(status, 'x'))).toBe(false)
  })
  it('never retries a bug (an unexpected error)', () => {
    expect(shouldRetry(0, new TypeError('x is undefined'))).toBe(false)
  })
  it('never retries a change (a mutation), which could be done twice', () => {
    expect(createQueryClient().getDefaultOptions().mutations?.retry).toBe(false)
  })
  it('fails at once with no connection, for reads and for saves, instead of waiting for the signal (a save must never fire later by itself)', () => {
    const defaults = createQueryClient().getDefaultOptions()
    expect(defaults.queries?.networkMode).toBe('always')
    expect(defaults.mutations?.networkMode).toBe('always')
  })
  it('re-checks the session when the app comes back to the front', () => {
    expect(createQueryClient().getDefaultOptions().queries?.refetchOnWindowFocus).toBe(true)
  })
})
