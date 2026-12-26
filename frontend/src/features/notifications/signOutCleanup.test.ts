import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetSubscription } from './api'
import { turnOff } from './browserPush'
import { CLEANUP_LIMIT_MS, switchOffThisPhone } from './signOutCleanup'

vi.mock('./api', () => ({ forgetSubscription: vi.fn() }))
vi.mock('./browserPush', () => ({ browserEnv: vi.fn(() => ({ pretend: 'phone' })), turnOff: vi.fn() }))
const mockTurnOff = vi.mocked(turnOff)

beforeEach(() => {
  mockTurnOff.mockReset()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('switching this phone off before signing out', () => {
  it('turns it off with the lenient setting (a failure to tell the server is ignored)', async () => {
    mockTurnOff.mockResolvedValue(undefined)
    await switchOffThisPhone()
    expect(mockTurnOff).toHaveBeenCalledWith({ pretend: 'phone' }, forgetSubscription, false)
  })

  it('never stops a person from signing out, whatever goes wrong', async () => {
    mockTurnOff.mockRejectedValue(new Error('the phone refused'))
    await expect(switchOffThisPhone()).resolves.toBeUndefined()
  })

  it('does not wait forever for a phone that never answers', async () => {
    mockTurnOff.mockReturnValue(new Promise(() => undefined))
    let finished = false
    const waiting = switchOffThisPhone().then(() => void (finished = true))
    await vi.advanceTimersByTimeAsync(CLEANUP_LIMIT_MS - 1)
    expect(finished).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    await waiting
    expect(finished).toBe(true)
  })
})
