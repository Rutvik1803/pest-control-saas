import { createContext, useContext } from 'react'

import type { SessionUser } from './api'

export const SESSION_KEY = ['session'] as const

export type SessionState =
  | { status: 'loading' }
  /** `visitor`: never signed in. `expired`: the session ended behind our back. `signedOut`: the person pressed Sign out. */
  | { status: 'signedOut'; reason: 'visitor' | 'expired' | 'signedOut' }
  | { status: 'unreachable'; message: string; retry: () => void }
  | { status: 'signedIn'; user: SessionUser }

export type Session = {
  state: SessionState
  /** Call right after a successful sign-in, with the user the server returned. */
  signIn: (user: SessionUser) => void
  /** Ends the session on the server, then wipes everything held in the app. Throws if the server could not be told. */
  signOut: () => Promise<void>
}

export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession must be used inside <SessionProvider>')
  return session
}

/** For screens that only render when somebody is signed in (the route guard guarantees it). */
export function useSignedInUser(): SessionUser {
  const { state } = useSession()
  if (state.status !== 'signedIn') throw new Error('useSignedInUser called while nobody is signed in')
  return state.user
}
