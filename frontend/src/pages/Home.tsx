import { useEffect, useState } from 'react'

import { client, unwrap } from '@/api/client'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'

// The connection card is TEMPORARY (removed in step 5): it proves the app reaches the API through the proxy,
// and shows how "not signed in" becomes a friendly message.
export function Home() {
  const [health, setHealth] = useState('checking...')
  const [session, setSession] = useState('checking...')

  useEffect(() => {
    unwrap(client.GET('/health'))
      .then(() => setHealth('reachable'))
      .catch((e: Error) => setHealth(e.message))
    unwrap(client.GET('/auth/me'))
      .then(() => setSession('signed in'))
      .catch((e: Error) => setSession(e.message))
  }, [])

  return (
    <>
      <PageHeader title="Home" description="Your day at a glance arrives in step 8." action={<Button>Add customer</Button>} />
      <section aria-labelledby="conn" className="rounded-xl border p-4">
        <h2 id="conn" className="mb-2 text-lg font-semibold">
          Connection check (temporary)
        </h2>
        <p>API: {health}</p>
        <p>Session: {session}</p>
      </section>
    </>
  )
}
