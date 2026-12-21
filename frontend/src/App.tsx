import { useEffect, useState } from 'react'

import { client, unwrap } from './api/client'

// TEMPORARY (removed in step 5): proves the app can reach the API through the dev proxy,
// and shows how an expected "not signed in" answer turns into a friendly message.
export default function App() {
  const [health, setHealth] = useState('checking...')
  const [me, setMe] = useState('checking...')

  useEffect(() => {
    unwrap(client.GET('/health'))
      .then((r) => setHealth(`reachable (${JSON.stringify(r)})`))
      .catch((e: Error) => setHealth(`problem: ${e.message}`))
    unwrap(client.GET('/auth/me'))
      .then(() => setMe('signed in'))
      .catch((e: Error) => setMe(`${e.message}`))
  }, [])

  return (
    <main style={{ padding: '1.5rem' }}>
      <h1>Pest Control</h1>
      <p>The app is being built. Login arrives in step 5.</p>
      <p>API: {health}</p>
      <p>Session: {me}</p>
    </main>
  )
}
