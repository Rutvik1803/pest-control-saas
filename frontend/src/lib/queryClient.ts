import { QueryClient } from '@tanstack/react-query'

import { ApiError } from '@/api/client'

/** Retry only problems that may pass (no connection, server trouble), at most twice. 4xx answers will not change. */
export function shouldRetry(failures: number, error: unknown): boolean {
  return failures < 2 && error instanceof ApiError && (error.status === 0 || error.status >= 500)
}

/**
 * One place that decides how the app fetches data.
 * - Only problems that may pass (no connection, server trouble) are retried, a couple of times. A 4xx answer
 *   (not allowed, not found, bad input) will not change by asking again.
 * - Answers are kept in memory only. Nothing is written to browser storage, and everything is wiped on sign-out.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // 'always': with no connection a request fails at once and the screen says so (with Try again). The library's own default
        // would hold the request back and leave "Loading…" on the screen until the signal returns.
        networkMode: 'always',
        retry: shouldRetry,
        staleTime: 30_000,
        refetchOnWindowFocus: true, // coming back to the app re-checks that the session is still valid
      },
      // Also 'always' for saves: a payment or an erase tapped with no signal must FAIL and say so, not wait and fire by itself minutes
      // later when the signal returns, when the person has long since moved on.
      mutations: { networkMode: 'always', retry: false },
    },
  })
}
