import { useState } from 'react'

import { useSession } from './sessionContext'

/** Sign out with a visible "working" state, and a plain message (staying signed in) if the server could not be told. */
export function useSignOut() {
  const { signOut } = useSession()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await signOut()
    } catch {
      setError("We couldn't sign you out. Check your connection and try again.")
      setPending(false)
    }
  }
  return { run, pending, error }
}

export const ROLE_LABEL = { owner: 'Owner', staff: 'Staff', technician: 'Technician' } as const
