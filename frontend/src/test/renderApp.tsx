import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation, type InitialEntry } from 'react-router'

import { SessionProvider } from '@/features/auth/session'
import { createQueryClient } from '@/lib/queryClient'

/** Shows where the app currently is, so tests can say "it ended up on /login". */
export function Where() {
  const location = useLocation()
  return (
    <div data-testid="where" data-search={location.search} data-state={JSON.stringify(location.state ?? null)}>
      {location.pathname}
    </div>
  )
}

/** The app's real providers around any screen, with a fresh in-memory cache per test. */
export function renderApp(ui: ReactElement, entry: InitialEntry = '/') {
  const queryClient = createQueryClient()
  // Tests want a failure to show at once. The retry rule itself is tested in queryClient.test.ts.
  queryClient.setDefaultOptions({ ...queryClient.getDefaultOptions(), queries: { ...queryClient.getDefaultOptions().queries, retry: false } })
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <SessionProvider>
          {ui}
          <Where />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...utils, queryClient }
}
