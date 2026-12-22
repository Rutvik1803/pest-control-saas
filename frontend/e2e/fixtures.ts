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
export type FakeWarranty = { customer: { id: number; name: string; phone: string; area: string | null; address: string | null }; job_id: number; completed_at: string | null; service_name: string; area_sqft: string; warranty_months: number; warranty_ends_on: string; days_left: number; status: 'active' | 'expiring' | 'expired' }
export type FakeJob = { id: number; status: 'quoted' | 'scheduled' | 'completed' | 'cancelled'; scheduled_date: string | null; customer: { id: number; name: string; phone: string; area: string | null }; technician: { id: number; name: string } | null; total_amount: string; customer_confirmed: boolean; created_at: string }

export const fakeJob = (id: number, over: Partial<FakeJob> = {}): FakeJob => ({
  id, status: 'scheduled', scheduled_date: '2026-12-21', customer: { id: 2, name: 'Mehul Shah', phone: '9876500002', area: 'Satellite' },
  technician: { id: 3, name: 'Imran Khan' }, total_amount: '3000.00', customer_confirmed: false, created_at: '2026-12-01T10:00:00Z', ...over,
})

export type FakeMyJob = { id: number; status: 'scheduled' | 'completed'; scheduled_date: string | null; customer: { name: string; phone: string; address: string | null; area: string | null }; items: { service_name: string; area_sqft: string; warranty_months: number }[]; notes: string | null; completion_notes: string | null; completed_at: string | null }
export const myJob = (id: number, over: Partial<FakeMyJob> = {}): FakeMyJob => ({
  id, status: 'scheduled', scheduled_date: '2026-12-21', customer: { name: `Customer ${id}`, phone: '9876500002', address: '12, Shyamal Society', area: 'Satellite' },
  items: [{ service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24 }], notes: null, completion_notes: null, completed_at: null, ...over,
})

export type FakePhoto = { id: number; job_id: number; created_at: string; uploaded_by_name: string | null; width: number | null; height: number | null; size_bytes: number; url: string }
/** A real, tiny picture the fake server hands out for every photo (so a screen really has something to draw). */
export const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCzRRRWByn/2Q==', 'base64')

export type FakeService = { id: number; name: string; pest_type: 'cockroach' | 'termite' | 'rodent' | 'other'; rate_per_sqft: string; warranty_months: number; is_active: boolean }
export const SAMPLE_SERVICES: FakeService[] = [
  { id: 1, name: 'Cockroach - drilling', pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24, is_active: true },
  { id: 2, name: 'Termite - drilling', pest_type: 'termite', rate_per_sqft: '12.00', warranty_months: 60, is_active: true },
  { id: 3, name: 'Gel (old)', pest_type: 'cockroach', rate_per_sqft: '1.25', warranty_months: 0, is_active: false },
]

/** Whole hundredths from "2.50" (the fake server's own exact arithmetic: no floating point). */
const hundredths = (text: string) => { const [w = '0', f = ''] = text.split('.'); return BigInt(w) * 100n + BigInt(f.padEnd(2, '0')) }
const asText = (v: bigint) => `${v / 100n}.${String(v % 100n).padStart(2, '0')}`

export const SAMPLE_CUSTOMERS: FakeCustomer[] = [
  customer(1, { name: 'Asha Patel', phone: '9876500001', area: 'Bopal', address: '4, Lake View, Bopal' }),
  customer(2, { name: 'Mehul Shah', phone: '9876500002', area: 'Satellite', address: '12, Shyamal Society', notes: 'PRIVATE NOTE: pays late' }),
  customer(3, { name: 'Ravi Desai', phone: '+919876500003', area: 'Navrangpura', whatsapp_opt_out: true }),
]

export const SAMPLE_WARRANTIES: FakeWarranty[] = [
  { customer: { id: 2, name: 'Mehul Shah', phone: '9876500002', area: 'Satellite', address: null }, job_id: 11, completed_at: '2026-01-10', service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24, warranty_ends_on: '2028-01-10', days_left: 385, status: 'active' },
  { customer: { id: 2, name: 'Mehul Shah', phone: '9876500002', area: 'Satellite', address: null }, job_id: 12, completed_at: '2025-06-01', service_name: 'Termite - drilling', area_sqft: '900.00', warranty_months: 12, warranty_ends_on: '2027-01-05', days_left: 15, status: 'expiring' },
]
export const SAMPLE_JOBS: FakeJob[] = [
  { id: 11, status: 'completed', scheduled_date: '2026-01-10', customer: { id: 2, name: 'Mehul Shah', phone: '9876500002', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' }, total_amount: '3000.00', customer_confirmed: false, created_at: '2026-01-01T10:00:00Z' },
  { id: 13, status: 'scheduled', scheduled_date: '2027-02-01', customer: { id: 2, name: 'Mehul Shah', phone: '9876500002', area: 'Satellite' }, technician: { id: 3, name: 'Imran Khan' }, total_amount: '123456.00', customer_confirmed: true, created_at: '2026-12-01T10:00:00Z' },
  { id: 14, status: 'quoted', scheduled_date: null, customer: { id: 2, name: 'Mehul Shah', phone: '9876500002', area: 'Satellite' }, technician: null, total_amount: '1500.50', customer_confirmed: false, created_at: '2026-12-10T10:00:00Z' },
]

/** What the fake server currently believes. Tests change `user` to sign people in, out, or let a session "expire". */
export type FakeSession = {
  user: User | null; overview: Overview; overviewStatus: number; overviewDelayMs: number
  customers: FakeCustomer[]; customersStatus: number; customerSearches: string[]; customerPosts: Record<string, unknown>[]
  customerPatches: Record<string, unknown>[]; warranties: FakeWarranty[]; jobs: FakeJob[]; historyStatus: number
  services: FakeService[]; servicePosts: Record<string, unknown>[]; servicePatches: Record<string, unknown>[]; quoteRequests: Record<string, unknown>[]; servicesStatus: number; quoteStatus: number; quoteDelayMs: number; customersDelayMs: number
  jobPosts: Record<string, unknown>[]; jobsStatus: number; jobDetails: Map<number, unknown>
  jobPatches: Record<string, unknown>[]; jobActions: string[]; jobListQueries: string[]; jobsDelayMs: number; jobActionsStatus: number
  myJobs: FakeMyJob[]; myJobsStatus: number; myJobsDelayMs: number; myJobsCalls: number
  myPhotos: FakePhoto[]; reportsOpened: number[]; photoDeletes: number[]; photoDeleteDelayMs: number; myUploads: { jobId: number; bytes: number; contentType: string; width: number; height: number }[]; myCompletes: { id: number; notes: string | null }[]; myActionStatus: number; myUploadDelayMs: number; myUploadFailures: number
}

/**
 * Every test gets a fake API, so these checks never depend on the backend being up and always see the same
 * answers. Real-backend flows are tested separately (e2e-real).
 * `role` says who is signed in when the test starts (null = nobody). Default: the owner.
 */
export const test = base.extend<{ role: Role | null; session: FakeSession; requests: string[] }>({
  role: ['owner', { option: true }],
  session: async ({ role }, use) => {
    await use({ user: role ? USERS[role] : null, overview: { ...SAMPLE_OVERVIEW }, overviewStatus: 200, overviewDelayMs: 0, customers: SAMPLE_CUSTOMERS.map((c) => ({ ...c })), customersStatus: 200, customerSearches: [], customerPosts: [], customerPatches: [], warranties: SAMPLE_WARRANTIES.map((w) => ({ ...w })), jobs: SAMPLE_JOBS.map((j) => ({ ...j })), historyStatus: 200, services: SAMPLE_SERVICES.map((v) => ({ ...v })), servicePosts: [], servicePatches: [], quoteRequests: [], servicesStatus: 200, quoteStatus: 200, quoteDelayMs: 0, customersDelayMs: 0, jobPosts: [], jobsStatus: 200, jobDetails: new Map(), jobPatches: [], jobActions: [], jobListQueries: [], jobsDelayMs: 0, jobActionsStatus: 200, myJobs: [], myJobsStatus: 200, myJobsDelayMs: 0, myJobsCalls: 0, myPhotos: [], reportsOpened: [], photoDeletes: [], photoDeleteDelayMs: 0, myUploads: [], myCompletes: [], myActionStatus: 200, myUploadDelayMs: 0, myUploadFailures: 0 })
  },
  requests: [async ({ page, session }, use) => {
    const seen: string[] = []
    page.on('request', (request) => seen.push(request.url()))
    // Only addresses that START with /api/ (not the app's own files such as /src/api/client.ts).
    await page.context().route((url) => url.pathname.startsWith('/api/'), async (route) => { // on the whole browser, so a new tab (a photo, the report) is served by the fake API too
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
      if (path === '/api/my/jobs') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role !== 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        session.myJobsCalls += 1
        if (session.myJobsDelayMs) await new Promise((r) => setTimeout(r, session.myJobsDelayMs))
        if (session.myJobsStatus !== 200) return route.fulfill({ status: session.myJobsStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        return route.fulfill({ json: session.myJobs }) // no prices and no pay: the real server never sends them to a technician
      }
      const takePhoto = async (jobId: number, route: import('@playwright/test').Route) => {
        // Sending a photo: the same rules as the real server (a real picture, at most 8 MB, at most 12 a visit).
        const mine = { id: jobId }
        const photosOf = () => session.myPhotos.filter((p) => p.job_id === mine.id)
        const bytes = route.request().postDataBuffer() ?? Buffer.alloc(0)
        const contentType = route.request().headers()['content-type'] ?? ''
        // The picture's own size, read from its JPEG header, so tests can see what the phone really sent.
        let [width, height] = [0, 0]
        for (let i = bytes.indexOf(Buffer.from([0xff, 0xd8])); i > -1 && i < bytes.length - 9; i++) {
          if (bytes[i] === 0xff && (bytes[i + 1] === 0xc0 || bytes[i + 1] === 0xc2)) { height = bytes.readUInt16BE(i + 5); width = bytes.readUInt16BE(i + 7); break }
        }
        session.myUploads.push({ jobId: mine.id, bytes: bytes.length, contentType, width, height })
        if (session.myUploadDelayMs) await new Promise((r) => setTimeout(r, session.myUploadDelayMs))
        if (session.myUploadFailures > 0) { session.myUploadFailures -= 1; return route.abort('connectionrefused') }
        if (photosOf().length >= 12) return route.fulfill({ status: 409, json: { detail: 'A job can have at most 12 photos.' } })
        if (bytes.length > 8_000_000) return route.fulfill({ status: 413, json: { detail: 'The photo is too large.' } })
        const start = bytes.indexOf('\r\n\r\n')
        const body = start === -1 ? Buffer.alloc(0) : bytes.subarray(start + 4)
        if (!contentType.startsWith('multipart/form-data') || !bytes.includes('name="file"') || body[0] !== 0xff || body[1] !== 0xd8) {
          return route.fulfill({ status: 422, json: { detail: 'That is not a valid photo.' } })
        }
        const made: FakePhoto = { id: 500 + session.myPhotos.length, job_id: mine.id, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: session.user!.name, width: 16, height: 16, size_bytes: body.length, url: `/photos/${500 + session.myPhotos.length}` }
        session.myPhotos.push(made)
        return route.fulfill({ status: 201, json: made })
      }
      const myOne = /^\/api\/my\/jobs\/([^/]+)(\/complete|\/photos)?$/.exec(path)
      if (myOne) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role !== 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const mine = session.myJobs.find((j) => String(j.id) === myOne[1])
        if (!mine) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } }) // someone else's looks the same as missing
        const method = route.request().method()
        const photosOf = () => session.myPhotos.filter((p) => p.job_id === mine.id)
        if (!myOne[2]) return route.fulfill({ json: mine })
        if (session.myActionStatus !== 200 && method !== 'GET') return route.fulfill({ status: session.myActionStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (myOne[2] === '/complete') {
          const body = route.request().postDataJSON() as { notes?: string | null }
          session.myCompletes.push({ id: mine.id, notes: body.notes ?? null })
          if (session.myJobsDelayMs) await new Promise((r) => setTimeout(r, session.myJobsDelayMs))
          if (mine.status === 'completed') return route.fulfill({ status: 409, json: { detail: 'This job is already completed.' } })
          if (mine.scheduled_date && mine.scheduled_date > '2026-12-21') return route.fulfill({ status: 409, json: { detail: 'This job is scheduled for a later date.' } })
          mine.status = 'completed'
          mine.completion_notes = body.notes ?? null
          mine.completed_at = '2026-12-21T10:00:00Z'
          return route.fulfill({ json: mine })
        }
        if (method === 'GET') return route.fulfill({ json: photosOf() })
        return takePhoto(mine.id, route)
      }
      const officePhotos = /^\/api\/jobs\/([^/]+)\/photos$/.exec(path)
      if (officePhotos) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const found = session.jobs.find((j) => String(j.id) === officePhotos[1])
        if (!found) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } })
        if (route.request().method() === 'GET') {
          if (session.jobsDelayMs) await new Promise((r) => setTimeout(r, session.jobsDelayMs))
          return route.fulfill({ json: session.myPhotos.filter((p) => p.job_id === found.id) })
        }
        if (session.myActionStatus !== 200) return route.fulfill({ status: session.myActionStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (found.status !== 'scheduled' && found.status !== 'completed') return route.fulfill({ status: 409, json: { detail: 'Photos can only be added to a scheduled or completed job.' } })
        return takePhoto(found.id, route)
      }
      const reportOf = /^\/api\/jobs\/([^/]+)\/report$/.exec(path)
      if (reportOf) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const found = session.jobs.find((j) => String(j.id) === reportOf[1])
        if (!found) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } })
        if (found.status !== 'completed') return route.fulfill({ status: 409, json: { detail: 'A service report is only available for a completed job.' } })
        session.reportsOpened.push(found.id)
        return route.fulfill({ status: 200, contentType: 'text/html', body: `<!DOCTYPE html><html lang="en"><head><title>Service report</title></head><body><h1>SERVICE REPORT</h1><p>Job #${found.id}</p><p>${found.customer.name.replace(/</g, '&lt;')}</p></body></html>` })
      }
      const onePhoto = /^\/api\/photos\/(\d+)$/.exec(path)
      if (onePhoto) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        const found = session.myPhotos.find((p) => String(p.id) === onePhoto[1])
        if (!found) return route.fulfill({ status: 404, json: { detail: 'Photo not found.' } })
        if (route.request().method() === 'DELETE') {
          if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
          if (session.myActionStatus !== 200) return route.fulfill({ status: session.myActionStatus, json: { detail: 'internal secret: pg_hba.conf' } })
          if (session.photoDeleteDelayMs) await new Promise((r) => setTimeout(r, session.photoDeleteDelayMs))
          session.photoDeletes.push(found.id)
          session.myPhotos = session.myPhotos.filter((p) => p.id !== found.id)
          return route.fulfill({ status: 204 })
        }
        return route.fulfill({ status: 200, contentType: 'image/jpeg', body: TINY_JPEG })
      }
      if (path === '/api/technicians') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        return route.fulfill({ json: [{ id: 3, name: 'Imran Khan' }, { id: 5, name: 'Zubin Mistry' }] }) // names only: the real list has no pay either
      }
      const priceLines = (lines: { service_id: number; area_sqft: string }[]) => {
        let total = 0n
        const out = []
        for (const [i, line] of lines.entries()) {
          const found = session.services.find((v) => v.id === line.service_id && v.is_active)
          if (!found) return { error: `Service not found (line ${i + 1}).` as string }
          const area = hundredths(line.area_sqft)
          const amount = (area * hundredths(found.rate_per_sqft) + 50n) / 100n // round half up to whole paise
          total += amount
          out.push({ service_id: found.id, service_name: found.name, area_sqft: asText(area), rate_per_sqft: found.rate_per_sqft, amount: asText(amount), warranty_months: found.warranty_months, warranty_ends_on: null })
        }
        return { lines: out, total: asText(total) }
      }
      const jobOut = (job: FakeJob, items: ReturnType<typeof priceLines>['lines'], notes: string | null) => ({
        ...job, items: items ?? [], notes, completion_notes: null, completed_at: null,
        technician_cut: session.user?.role === 'owner' && job.technician ? (job.technician.id === 3 ? '150.00' : '175.00') : null,
      })
      if (path === '/api/jobs' && route.request().method() === 'POST') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const body = route.request().postDataJSON() as { customer_id: number; lines: { service_id: number; area_sqft: string }[]; technician_id?: number; scheduled_date?: string; notes?: string }
        session.jobPosts.push(body)
        if (session.jobsStatus !== 200) return route.fulfill({ status: session.jobsStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (body.scheduled_date && body.scheduled_date < '2026-12-21') return route.fulfill({ status: 422, json: { detail: 'The date is in the past.' } })
        if (body.scheduled_date && body.scheduled_date > '2027-12-22') return route.fulfill({ status: 422, json: { detail: 'The date is more than a year away.' } })
        const who = session.customers.find((c) => c.id === body.customer_id)
        if (!who) return route.fulfill({ status: 404, json: { detail: 'Customer not found.' } })
        if (who.name.startsWith('Erased customer')) return route.fulfill({ status: 409, json: { detail: "This customer's data was erased. Add them as a new customer instead." } })
        const tech = body.technician_id === undefined ? null : [{ id: 3, name: 'Imran Khan' }, { id: 5, name: 'Zubin Mistry' }].find((t) => t.id === body.technician_id)
        if (body.technician_id !== undefined && !tech) return route.fulfill({ status: 404, json: { detail: 'Technician not found.' } })
        const priced = priceLines(body.lines)
        if ('error' in priced) return route.fulfill({ status: 404, json: { detail: priced.error } })
        const job: FakeJob = {
          id: 200 + session.jobs.length, status: tech && body.scheduled_date ? 'scheduled' : 'quoted', scheduled_date: body.scheduled_date ?? null,
          customer: { id: who.id, name: who.name, phone: who.phone, area: who.area }, technician: tech ?? null, total_amount: priced.total, customer_confirmed: false, created_at: '2026-12-21T10:00:00Z',
        }
        session.jobs.push(job)
        session.jobDetails.set(job.id, jobOut(job, priced.lines, body.notes ?? null))
        return route.fulfill({ status: 201, json: jobOut(job, priced.lines, body.notes ?? null) })
      }
      const TECHNICIANS = [{ id: 3, name: 'Imran Khan' }, { id: 5, name: 'Zubin Mistry' }]
      const detailOf = (found: FakeJob) => {
        const kept = session.jobDetails.get(found.id) ?? jobOut(found, priceLines([{ service_id: 1, area_sqft: '1200.00' }]).lines, 'Seeded notes')
        // The list row and the detail are one job: whatever changed on the row shows in the detail too.
        return { ...(kept as object), status: found.status, scheduled_date: found.scheduled_date, technician: found.technician, customer_confirmed: found.customer_confirmed, technician_cut: jobOut(found, [], null).technician_cut }
      }
      const acting = /^\/api\/jobs\/([^/]+)\/(cancel|confirm|unconfirm)$/.exec(path)
      if (acting && route.request().method() === 'POST') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const found = session.jobs.find((j) => String(j.id) === acting[1])
        if (!found) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } })
        session.jobActions.push(`${acting[2]} ${found.id}`)
        if (session.jobsDelayMs) await new Promise((r) => setTimeout(r, session.jobsDelayMs))
        if (session.jobActionsStatus !== 200) return route.fulfill({ status: session.jobActionsStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (acting[2] === 'cancel') {
          if (found.status !== 'quoted' && found.status !== 'scheduled') return route.fulfill({ status: 409, json: { detail: 'Only a quoted or scheduled job can be cancelled.' } })
          found.status = 'cancelled'
        } else {
          if (found.status !== 'scheduled') return route.fulfill({ status: 409, json: { detail: 'Only a scheduled job can be confirmed or unconfirmed.' } })
          found.customer_confirmed = acting[2] === 'confirm'
        }
        return route.fulfill({ json: detailOf(found) })
      }
      const oneJob = /^\/api\/jobs\/([^/]+)$/.exec(path)
      if (oneJob) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const found = session.jobs.find((j) => String(j.id) === oneJob[1])
        if (!found) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } })
        if (route.request().method() === 'PATCH') {
          const body = route.request().postDataJSON() as { technician_id?: number; scheduled_date?: string | null; notes?: string | null }
          session.jobPatches.push(body)
          if (session.jobsDelayMs) await new Promise((r) => setTimeout(r, session.jobsDelayMs))
          if (session.jobActionsStatus !== 200) return route.fulfill({ status: session.jobActionsStatus, json: { detail: 'internal secret: pg_hba.conf' } })
          if (found.status !== 'quoted' && found.status !== 'scheduled') return route.fulfill({ status: 409, json: { detail: 'A finished job cannot be changed.' } })
          if (body.scheduled_date && body.scheduled_date < '2026-12-21') return route.fulfill({ status: 422, json: { detail: 'The date is in the past.' } })
          if (body.scheduled_date && body.scheduled_date > '2027-12-22') return route.fulfill({ status: 422, json: { detail: 'The date is more than a year away.' } })
          const tech = body.technician_id === undefined ? undefined : TECHNICIANS.find((t) => t.id === body.technician_id)
          if (body.technician_id !== undefined && !tech) return route.fulfill({ status: 404, json: { detail: 'Technician not found.' } })
          if (tech) found.technician = tech // the new technician's own pay rate now applies (see technician_cut in detailOf)
          if (body.scheduled_date !== undefined && body.scheduled_date !== found.scheduled_date) found.customer_confirmed = false // moving the visit clears the customer's yes
          if (body.scheduled_date !== undefined) found.scheduled_date = body.scheduled_date
          if (found.technician && found.scheduled_date) found.status = 'scheduled'
          if ('notes' in body) session.jobDetails.set(found.id, { ...(detailOf(found) as object), notes: body.notes ?? null })
          return route.fulfill({ json: detailOf(found) })
        }
        return route.fulfill({ json: detailOf(found) })
      }
      if (path === '/api/quotes/calculate') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const body = route.request().postDataJSON() as { lines: { service_id: number; area_sqft: string }[]; technician_id?: number }
        session.quoteRequests.push(body)
        if (session.quoteDelayMs) await new Promise((r) => setTimeout(r, session.quoteDelayMs))
        if (session.quoteStatus !== 200) return route.fulfill({ status: session.quoteStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (body.technician_id !== undefined && session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the owner can see technician pay.' } })
        let total = 0n
        const lines = []
        for (const [i, line] of body.lines.entries()) {
          const found = session.services.find((v) => v.id === line.service_id && v.is_active)
          if (!found) return route.fulfill({ status: 404, json: { detail: `Service not found (line ${i + 1}).` } })
          const area = hundredths(line.area_sqft)
          const raw = area * hundredths(found.rate_per_sqft) // hundredths of hundredths
          const amount = (raw + 50n) / 100n // round half up to whole paise
          total += amount
          lines.push({ service_id: found.id, service_name: found.name, area_sqft: asText(area), rate_per_sqft: found.rate_per_sqft, amount: asText(amount), warranty_months: found.warranty_months })
        }
        const cut = body.technician_id !== undefined ? hundredths('150.00') : null
        return route.fulfill({ json: { lines, total: asText(total), technician_cut: cut === null ? null : asText(cut), owner_keeps: cut === null ? null : asText(total - cut) } })
      }
      const oneService = /^\/api\/services\/(\d+)$/.exec(path)
      if (path === '/api/services' || oneService) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (session.servicesStatus !== 200) return route.fulfill({ status: session.servicesStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const method = route.request().method()
        if (method !== 'GET' && session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (method === 'GET') {
          const all = new URL(route.request().url()).searchParams.get('include_inactive') === 'true'
          return route.fulfill({ json: session.services.filter((v) => v.is_active || all).sort((a, b) => a.name.localeCompare(b.name)) })
        }
        const body = route.request().postDataJSON() as Record<string, unknown>
        if (method === 'POST') {
          session.servicePosts.push(body)
          if (session.services.some((v) => v.name === body['name'])) return route.fulfill({ status: 409, json: { detail: 'You already have a service with that name.' } })
          if (body['name'] === 'Banned name') return route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'name'], msg: 'That name cannot be used.', type: 'value_error' }] } })
          const made: FakeService = { id: 100 + session.services.length, name: String(body['name']), pest_type: body['pest_type'] as FakeService['pest_type'], rate_per_sqft: String(body['rate_per_sqft']), warranty_months: Number(body['warranty_months']), is_active: true }
          session.services.push(made)
          return route.fulfill({ status: 201, json: made })
        }
        const target = session.services.find((v) => String(v.id) === oneService?.[1])
        if (!target) return route.fulfill({ status: 404, json: { detail: 'Service not found.' } })
        session.servicePatches.push(body)
        Object.assign(target, body)
        return route.fulfill({ json: target })
      }
      if (path === '/api/warranties' || path === '/api/jobs') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (session.historyStatus !== 200) return route.fulfill({ status: session.historyStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const params = new URL(route.request().url()).searchParams
        if (path === '/api/jobs') session.jobListQueries.push(params.toString())
        if (path === '/api/jobs' && session.jobsDelayMs) await new Promise((r) => setTimeout(r, session.jobsDelayMs))
        const wanted = Number(params.get('customer_id'))
        const rows = path === '/api/warranties' ? session.warranties.filter((w) => w.customer.id === wanted) : (() => {
          // The same filters and order as the real server: soonest first, no date last, then by id; 50 a page by default.
          const [status, from, to, tech, confirmed] = ['status', 'date_from', 'date_to', 'technician_id', 'confirmed'].map((key) => params.get(key))
          const matching = session.jobs
            .filter((j) => !params.has('customer_id') || j.customer.id === wanted)
            .filter((j) => !status || j.status === status)
            .filter((j) => !from || (j.scheduled_date !== null && j.scheduled_date >= from))
            .filter((j) => !to || (j.scheduled_date !== null && j.scheduled_date <= to))
            .filter((j) => !tech || j.technician?.id === Number(tech))
            .filter((j) => confirmed === null || j.customer_confirmed === (confirmed === 'true'))
          const ordered = params.has('customer_id') ? matching : [...matching].sort((a, b) => (a.scheduled_date ?? '9999').localeCompare(b.scheduled_date ?? '9999') || a.id - b.id)
          const limit = Number(params.get('limit') ?? 50)
          const offset = Number(params.get('offset') ?? 0)
          return ordered.slice(offset, offset + limit)
        })()
        return route.fulfill({ json: rows })
      }
      const one = /^\/api\/customers\/([^/]+)$/.exec(path)
      if (one) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (session.customersStatus !== 200) return route.fulfill({ status: session.customersStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const found = session.customers.find((c) => String(c.id) === one[1])
        if (!found) return route.fulfill({ status: 404, json: { detail: 'Customer not found.' } })
        if (route.request().method() === 'PATCH') {
          const body = route.request().postDataJSON() as Record<string, unknown>
          session.customerPatches.push(body)
          if (found.name.startsWith('Erased customer')) return route.fulfill({ status: 409, json: { detail: "This customer's data was erased and cannot be edited." } })
          if (body['phone'] === '1111111111') return route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'phone'], msg: 'That number cannot be used.', type: 'value_error' }] } })
          Object.assign(found, body)
        }
        return route.fulfill({ json: found })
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
        if (session.customersDelayMs) await new Promise((r) => setTimeout(r, session.customersDelayMs))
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
