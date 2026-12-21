import { useMemo, useRef } from 'react'

/**
 * A lock that closes the instant it is taken, not after the screen has redrawn. A button that is disabled "while
 * saving" is still pressable for a moment after the first press (the screen has not updated yet), so a quick
 * double tap could send the same request twice. `start()` answers true once; until `finish()`, it answers false.
 */
export function useOneAtATime() {
  const busy = useRef(false)
  return useMemo(
    () => ({
      start(): boolean {
        if (busy.current) return false
        busy.current = true
        return true
      },
      finish(): void {
        busy.current = false
      },
    }),
    [],
  )
}
