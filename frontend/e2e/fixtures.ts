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

export type FakeCustomer = {
  id: number; name: string; phone: string; address: string | null; area: string | null; notes: string | null
  whatsapp_opt_out: boolean; created_at: string
}
export const customer = (n: number, over: Partial<FakeCustomer> = {}): FakeCustomer => ({
  id: n, name: `Customer ${String(n).padStart(3, '0')}`, phone: `98765${String(10000 + n)}`, address: null, area: null, notes: null,
  whatsapp_opt_out: false, created_at: '2026-12-01T10:00:00Z', ...over,
})
export const SAMPLE_CUSTOMERS: FakeCustomer[] = [
  customer(1, { name: 'Asha Patel', phone: '9876500001', area: 'Bopal', address: '4, Lake View, Bopal' }),
  customer(2, { name: 'Mehul Shah', phone: '9876500002', area: 'Satellite', address: '12, Shyamal Society', notes: 'PRIVATE NOTE: pays late' }),
  customer(3, { name: 'Ravi Desai', phone: '+919876500003', area: 'Navrangpura', whatsapp_opt_out: true }),
]

/** What the fake server currently believes. Tests change `user` to sign people in, out, or let a session "expire". */
export type FakeSession = {
  user: User | null; overview: Overview; overviewStatus: number; overviewDelayMs: number
  customers: FakeCustomer[]; customersStatus: number; customerSearches: string[]; customerPosts: Record<string, unknown>[]
}

/**
 * Every test gets a fake API, so these checks never depend on the backend being up and always see the same
 * answers. Real-backend flows are tested separately (e2e-real).
 * `role` says who is signed in when the test starts (null = nobody). Default: the owner.
 */
export const test = base.extend<{ role: Role | null; session: FakeSession; requests: string[] }>({
  role: ['owner', { option: true }],
  session: async ({ role }, use) => {
    await use({ user: role ? USERS[role] : null, overview: { ...SAMPLE_OVERVIEW }, overviewStatus: 200, overviewDelayMs: 0, customers: SAMPLE_CUSTOMERS.map((c) => ({ ...c })), customersStatus: 200, customerSearches: [], customerPosts: [] })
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
      if (path === '/api/customers') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (session.customersStatus !== 200) return route.fulfill({ status: session.customersStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const url = new URL(route.request().url())
        if (route.request().method() === 'POST') {
          const body = route.request().postDataJSON() as Record<string, unknown>
          session.customerPosts.push(body)
          if (body['phone'] === '1111111111') {
            return route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'phone'], msg: 'That number cannot be used.', type: 'value_error' }] } })
          }
          const made: FakeCustomer = { ...customer(session.customers.length + 100), name: String(body['name']), phone: String(body['phone']), area: (body['area'] as string) || null, address: (body['address'] as string) || null, notes: (body['notes'] as string) || null, whatsapp_opt_out: Boolean(body['whatsapp_opt_out']) }
          session.customers.push(made)
          return route.fulfill({ status: 201, json: made })
        }
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
        const limit = Number(url.searchParams.get('limit') ?? 50)
        const offset = Number(url.searchParams.get('offset') ?? 0)
        session.customerSearches.push(url.searchParams.get('q') ?? '')
        const digits = q.replace(/[ -]/g, '')
        const found = session.customers
          .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.area ?? '').toLowerCase().includes(q) || c.phone.includes(digits))
          .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
        return route.fulfill({ json: found.slice(offset, offset + limit) })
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
