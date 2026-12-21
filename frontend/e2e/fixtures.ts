import { test as base, expect } from '@playwright/test'

/**
 * Every test gets a fake API, so these checks never depend on the backend being up and always see the same
 * answers. Real-backend flows (login and later) are tested separately.
 */
export const test = base.extend<{ requests: string[] }>({
  requests: async ({ page }, use) => {
    const seen: string[] = []
    page.on('request', (request) => seen.push(request.url()))
    // Only addresses that START with /api/ (not the app's own files such as /src/api/client.ts).
    await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/health') return route.fulfill({ json: { status: 'ok' } })
      if (path === '/api/auth/me') return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
      return route.fulfill({ status: 404, json: { detail: 'Not found.' } })
    })
    await use(seen)
  },
})

export { expect }
