import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useOneAtATime } from './useOneAtATime'

describe('useOneAtATime', () => {
  it('lets the first start through and refuses the next ones at once, until it is finished', () => {
    const { result } = renderHook(() => useOneAtATime())
    expect(result.current.start()).toBe(true)
    expect(result.current.start()).toBe(false)
    expect(result.current.start()).toBe(false)
    result.current.finish()
    expect(result.current.start()).toBe(true)
  })
  it('keeps the same lock across redraws', () => {
    const { result, rerender } = renderHook(() => useOneAtATime())
    const lock = result.current
    lock.start()
    rerender()
    expect(result.current).toBe(lock)
    expect(result.current.start()).toBe(false)
  })
})
