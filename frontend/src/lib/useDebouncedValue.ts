import { useEffect, useState } from 'react'

/** Follows `value`, but only after it has stopped changing for `delayMs` (so typing in a search box asks the server once). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return settled
}
