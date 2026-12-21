import { test as base, expect } from '@playwright/test'

export type Role = 'owner' | 'staff' | 'technician'
export type User = { id: number; name: string; role: Role; business_id: number }

export const USERS: Record<Role, User> = {
  owner: { id: 1, name: 'Asha Patel', role: 'owner', business_id: 3 },
  staff: { id: 2, name: 'Ravi Shah', role: 'staff', business_id: 3 },
  technician: { id: 3, name: 'Imran Khan', role: 'technician', business_id: 3 },
}

export type Overview = {
  today: string; jobs_today: number; jobs_tomorrow: number; overdue_jobs: number; unconfirmed_tomorrow: number
  completed_not_invoiced: number; unpaid_invoices: number; unpaid_total: string; reminders_due: number
  warranties_expiring: number; technicians_owed_jobs: number | null; technicians_owed_total: string | null
}

export const SAMPLE_OVERVIEW: Overview = {
  today: '2026-12-21', jobs_today: 4, jobs_tomorrow: 6, overdue_jobs: 2, unconfirmed_tomorrow: 3, completed_not_invoiced: 1,
  unpaid_invoices: 5, unpaid_total: '123456.50', reminders_due: 7, warranties_expiring: 2,
  technicians_owed_jobs: 9, technicians_owed_total: '4500.00',
}

/** What the fake server currently believes. Tests change `user` to sign people in, out, or let a session "expire". */
export type FakeSession = { user: User | null; overview: Overview; overviewStatus: number; overviewDelayMs: number }

/**
 * Every test gets a fake API, so these checks never depend on the backend being up and always see the same
 * answers. Real-backend flows are tested separately (e2e-real).
 * `role` says who is signed in when the test starts (null = nobody). Default: the owner.
 */
export const test = base.extend<{ role: Role | null; session: FakeSession; requests: string[] }>({
  role: ['owner', { option: true }],
  session: async ({ role }, use) => {
    await use({ user: role ? USERS[role] : null, overview: { ...SAMPLE_OVERVIEW }, overviewStatus: 200, overviewDelayMs: 0 })
  },
  requests: [async ({ page, session }, use) => {
    const seen: string[] = []
    page.on('request', (request) => seen.push(request.url()))
    // Only addresses that START with /api/ (not the app's own files such as /src/api/client.ts).
    await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/health') return route.fulfill({ json: { status: 'ok' } })
      if (path === '/api/auth/me') {
        return session.user ? route.fulfill({ json: session.user }) : route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
      }
      if (path === '/api/overview') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (session.overviewDelayMs) await new Promise((r) => setTimeout(r, session.overviewDelayMs))
        if (session.overviewStatus !== 200) return route.fulfill({ status: session.overviewStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        // Like the real server: only the owner gets the technician-pay numbers.
        const owed = session.user.role === 'owner' ? {} : { technicians_owed_jobs: null, technicians_owed_total: null }
        return route.fulfill({ json: { ...session.overview, ...owed } })
      }
      if (path === '/api/auth/logout') {
        session.user = null
        return route.fulfill({ json: { status: 'logged out' } })
      }
      return route.fulfill({ status: 404, json: { detail: 'Not found.' } })
    })
    await use(seen)
  }, { auto: true }], // always installed, so no test can forget the fake API
})

export { expect }
