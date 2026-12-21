import { Navigate, Outlet, useLocation } from 'react-router'

import { Button } from '@/components/ui/button'

import type { Role } from './api'
import { roleHome } from './redirect'
import { useSession, useSignedInUser } from './sessionContext'

function FullPageMessage({ children, busy }: { children: React.ReactNode; busy?: boolean }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <div role={busy ? 'status' : 'alert'} className="text-lg text-muted-foreground">
        {children}
      </div>
    </main>
  )
}

/** Everything inside needs a signed-in user. Nothing inside is drawn until the server has confirmed who it is. */
export function RequireAuth() {
  const { state } = useSession()
  const location = useLocation()
  if (state.status === 'loading') return <FullPageMessage busy>Checking your sign-in…</FullPageMessage>
  if (state.status === 'unreachable') {
    return (
      <FullPageMessage>
        <p className="mb-4">{state.message}</p>
        <Button onClick={state.retry}>Try again</Button>
      </FullPageMessage>
    )
  }
  if (state.status === 'signedOut') {
    // A deliberate sign-out forgets where the person was. Otherwise remember it, so signing in returns them there.
    const carry = state.reason === 'signedOut' ? null : { from: location, expired: state.reason === 'expired' }
    return <Navigate to="/login" replace state={carry} />
  }
  return <Outlet />
}

/**
 * Sends a user to their own home when they open a screen that is not theirs. This keeps people tidy; it is NOT the
 * security. The server refuses what a role may not do, whatever the screen shows.
 */
export function RequireRole({ allow }: { allow: Role[] }) {
  const user = useSignedInUser()
  if (!allow.includes(user.role)) return <Navigate to={roleHome(user.role)} replace />
  return <Outlet />
}
