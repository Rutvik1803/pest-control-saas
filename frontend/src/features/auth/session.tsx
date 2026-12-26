import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { ApiError, setSessionLostHandler } from '@/api/client'
import { switchOffThisPhone } from '@/features/notifications/signOutCleanup'

import { fetchMe, logout, type SessionUser } from './api'
import { SESSION_KEY, SessionContext, type SessionState } from './sessionContext'

/**
 * Knows who is signed in, and ends the session cleanly in every way it can end:
 *  - the person presses Sign out,
 *  - the server says the session is gone (any call answered with 401),
 *  - the app comes back to the front after a long time and the session has expired.
 * Ending a session always wipes the in-memory cache, so one person's customers can never show up for the next.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  // 'always': whenever the app comes back to the front, ask the server again, even if the last answer is recent.
  // A revoked or expired session is then noticed at once. It is one small request.
  const query = useQuery({ queryKey: SESSION_KEY, queryFn: fetchMe, staleTime: 60_000, refetchOnWindowFocus: 'always' })
  const hadUser = useRef(false)
  // Why nobody is signed in any more. The route guard reads this and does the one and only redirect to sign-in,
  // so two parts of the app can never race over where the person ends up or what the sign-in page says.
  const [endedReason, setEndedReason] = useState<'expired' | 'signedOut' | null>(null)

  const endSession = useCallback(
    (reason: 'expired' | 'signedOut') => {
      hadUser.current = false
      setEndedReason(reason)
      void queryClient.cancelQueries()
      queryClient.removeQueries() // every cached answer, for every screen
      queryClient.setQueryData(SESSION_KEY, null)
    },
    [queryClient],
  )

  // Any request answered with 401 means the session ended behind our back (expired, signed out elsewhere, password changed).
  useEffect(() => {
    setSessionLostHandler(() => {
      if (hadUser.current) endSession('expired')
    })
    return () => setSessionLostHandler(undefined)
  }, [endSession])

  // A re-check (coming back to the app) found nobody signed in any more.
  useEffect(() => {
    if (query.data) hadUser.current = true
    else if (query.data === null && hadUser.current) endSession('expired')
  }, [query.data, endSession])

  const signIn = useCallback(
    (user: SessionUser) => {
      setEndedReason(null)
      queryClient.setQueryData(SESSION_KEY, user)
    },
    [queryClient],
  )

  const signOut = useCallback(async () => {
    await switchOffThisPhone() // first, while still signed in: the next person on this phone must not get this person's messages
    await logout() // if this fails the server session still exists, so we stay signed in and tell the person
    endSession('signedOut')
  }, [endSession])

  const state: SessionState = useMemo(() => {
    if (query.data) return { status: 'signedIn', user: query.data }
    if (query.data === null) return { status: 'signedOut', reason: endedReason ?? 'visitor' }
    if (query.isError) {
      const message = query.error instanceof ApiError ? query.error.message : 'Something went wrong. Please try again.'
      return { status: 'unreachable', message, retry: () => void query.refetch() }
    }
    return { status: 'loading' }
  }, [query, endedReason])

  const value = useMemo(() => ({ state, signIn, signOut }), [state, signIn, signOut])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
