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

export type FakeInvoice = { id: number; invoice_number: string; status: 'unpaid' | 'paid'; amount: string; issued_at: string; paid_at: string | null; payment_method: 'cash' | 'upi' | 'other' | null; job_id: number }

export type FakePayJob = { job_id: number; technician_id: number; completed_at: string; customer_name: string; technician_cut: string; payout_id: number | null }
export type FakePayout = { id: number; receipt_number: string; technician_id: number; paid_at: string; voided_at: string | null; job_ids: number[]; amounts: Record<number, string> }

export type FakeReminder = {
  id: number; kind: 'job_confirmation' | 'warranty_expiry' | 'followup' | 'payment_due'; status: 'pending' | 'sent' | 'skipped'; due_on: string; sent_at: string | null; job_id: number | null
  scheduled_date: string | null; customer: { id: number; name: string; phone: string; whatsapp_opt_out: boolean }; message: string; whatsapp_link: string | null; link_problem: string | null
}
export const reminder = (id: number, over: Partial<FakeReminder> = {}): FakeReminder => ({
  id, kind: 'job_confirmation', status: 'pending', due_on: '2026-12-21', sent_at: null, job_id: 55, scheduled_date: '2026-12-22',
  customer: { id: 2, name: `Customer ${id}`, phone: '9876500002', whatsapp_opt_out: false }, message: `Hello Customer ${id}, your pest control visit is tomorrow.`,
  whatsapp_link: `https://wa.me/919876500002?text=${encodeURIComponent(`Hello Customer ${id}, your pest control visit is tomorrow.`)}`, link_problem: null, ...over,
})

export type FakeReminderSettings = {
  confirmation_text: string; warranty_text: string; warranty_lead_days: number; followup_text: string; followup_days: number; payment_text: string; payment_days: number; country_code: string
}
export const DEFAULT_REMINDER_SETTINGS: FakeReminderSettings = {
  confirmation_text: 'Hello {customer_name}, this is {business_name}. Our technician will visit you on {date} for {service}. Please reply YES to confirm. Reply STOP if you do not want these messages.',
  warranty_text: 'Hello {customer_name}, this is {business_name}. Your warranty for {service} ends on {expires_on}. We can treat your home again to keep the pests away. Reply to book a visit. Reply STOP if you do not want these messages.',
  warranty_lead_days: 30,
  followup_text: 'Hello {customer_name}, this is {business_name}. We visited you on {date} for {service}. Is everything fine? If you see any pests again, please tell us and we will come back. Reply STOP if you do not want these messages.',
  followup_days: 0,
  payment_text: 'Hello {customer_name}, this is {business_name}. A gentle reminder that invoice {invoice_number} for {amount} is still unpaid. Thank you! Reply STOP if you do not want these messages.',
  payment_days: 0, country_code: '91',
}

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

export type FakeMember = { id: number; name: string; phone: string; role: Role; is_active: boolean; job_cut: string; created_at: string }
export const SAMPLE_TEAM: FakeMember[] = [
  { id: 1, name: 'Asha Patel', phone: '9000000001', role: 'owner', is_active: true, job_cut: '0.00', created_at: '2026-01-05T04:00:00Z' },
  { id: 3, name: 'Imran Khan', phone: '9000000003', role: 'technician', is_active: true, job_cut: '500.00', created_at: '2026-02-10T04:00:00Z' },
  { id: 2, name: 'Ravi Shah', phone: '9000000002', role: 'staff', is_active: true, job_cut: '0.00', created_at: '2026-03-01T04:00:00Z' },
  { id: 5, name: 'Zubin Mistry', phone: '9000000005', role: 'technician', is_active: false, job_cut: '450.00', created_at: '2026-04-01T04:00:00Z' },
]

export type FakeBusiness = { name: string; phone: string | null; address: string | null; upi_id: string | null; warranty_terms: string | null }
export const SAMPLE_BUSINESS: FakeBusiness = { name: 'Shah Pest Control', phone: '9876543210', address: '12 Shyamal Society, Satellite', upi_id: 'shahpest@okaxis', warranty_terms: 'The warranty covers the treated area only.' }

export type FakeAudit = { id: number; created_at: string; action: string; entity: string | null; entity_id: number | null; detail: Record<string, unknown>; ip: string | null; user: { id: number; name: string } | null }
/** `n` entries, newest first, one every ten minutes; the kind of entry cycles so filters have something to find. */
export function auditEntries(n: number): FakeAudit[] {
  const kinds: [string, string | null, Record<string, unknown>][] = [
    ['login_success', null, {}], ['invoice_paid', 'invoice', { method: 'upi' }], ['job_completed', 'job', {}], ['login_failed', null, {}],
    ['technician_pay_changed', 'user', { from: '500.00', to: '600.00' }], ['customer_created', 'customer', {}],
  ]
  return Array.from({ length: n }, (_, i) => {
    const [action, entity, detail] = kinds[i % kinds.length]!
    const id = n - i
    return { id, created_at: new Date(Date.parse('2026-12-22T12:00:00Z') - i * 600_000).toISOString(), action, entity, entity_id: entity ? 10 + (i % 7) : null, detail, ip: i % 3 === 0 ? '203.0.113.7' : null, user: i % 2 === 0 ? { id: 1, name: 'Asha Patel' } : { id: 3, name: 'Imran Khan' } }
  })
}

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
  warrantyQueries: string[]; warrantiesDelayMs: number
  networkDown: boolean
  audit: FakeAudit[]; auditQueries: string[]; auditStatus: number; auditDelayMs: number; exports: number[]; erasures: number[]; exportStatus: number; eraseStatus: number
  business: FakeBusiness; businessPatches: Record<string, unknown>[]; businessStatus: number; businessDelayMs: number
  team: FakeMember[]; teamStatus: number; teamDelayMs: number; teamActions: string[]; teamPosts: Record<string, unknown>[]; teamPasswords: string[]
  myJobs: FakeMyJob[]; myJobsStatus: number; myJobsDelayMs: number; myJobsCalls: number
  reminderSettings: FakeReminderSettings; settingsPatches: Record<string, unknown>[]; reminders: FakeReminder[]; reminderActions: string[]; remindersStatus: number; remindersDelayMs: number
  payTechs: { id: number; name: string; is_active: boolean }[]; payJobs: FakePayJob[]; payouts: FakePayout[]; payoutActions: string[]; payoutsStatus: number; payoutsDelayMs: number
  receiptsOpened: number[]
  invoices: FakeInvoice[]; billSearches: string[]; invoiceActions: string[]; invoicesDelayMs: number; invoicesStatus: number; billsOpened: number[]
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
    await use({ user: role ? USERS[role] : null, overview: { ...SAMPLE_OVERVIEW }, overviewStatus: 200, overviewDelayMs: 0, customers: SAMPLE_CUSTOMERS.map((c) => ({ ...c })), customersStatus: 200, customerSearches: [], customerPosts: [], customerPatches: [], warranties: SAMPLE_WARRANTIES.map((w) => ({ ...w })), jobs: SAMPLE_JOBS.map((j) => ({ ...j })), historyStatus: 200, services: SAMPLE_SERVICES.map((v) => ({ ...v })), servicePosts: [], servicePatches: [], quoteRequests: [], servicesStatus: 200, quoteStatus: 200, quoteDelayMs: 0, customersDelayMs: 0, jobPosts: [], jobsStatus: 200, jobDetails: new Map(), jobPatches: [], jobActions: [], jobListQueries: [], jobsDelayMs: 0, warrantyQueries: [], warrantiesDelayMs: 0, networkDown: false, audit: auditEntries(8), auditQueries: [], auditStatus: 200, auditDelayMs: 0, exports: [], erasures: [], exportStatus: 200, eraseStatus: 200, business: { ...SAMPLE_BUSINESS }, businessPatches: [], businessStatus: 200, businessDelayMs: 0, team: SAMPLE_TEAM.map((m) => ({ ...m })), teamStatus: 200, teamDelayMs: 0, teamActions: [], teamPosts: [], teamPasswords: [], jobActionsStatus: 200, myJobs: [], myJobsStatus: 200, myJobsDelayMs: 0, myJobsCalls: 0, reminderSettings: { ...DEFAULT_REMINDER_SETTINGS }, settingsPatches: [], reminders: [], reminderActions: [], remindersStatus: 200, remindersDelayMs: 0, payTechs: [{ id: 3, name: 'Imran Khan', is_active: true }, { id: 5, name: 'Zubin Mistry', is_active: true }], payJobs: [], payouts: [], payoutActions: [], payoutsStatus: 200, payoutsDelayMs: 0, receiptsOpened: [], invoices: [], billSearches: [], invoiceActions: [], invoicesDelayMs: 0, invoicesStatus: 200, billsOpened: [], myPhotos: [], reportsOpened: [], photoDeletes: [], photoDeleteDelayMs: 0, myUploads: [], myCompletes: [], myActionStatus: 200, myUploadDelayMs: 0, myUploadFailures: 0 })
  },
  requests: [async ({ page, session }, use) => {
    const seen: string[] = []
    page.on('request', (request) => seen.push(request.url()))
    // Only addresses that START with /api/ (not the app's own files such as /src/api/client.ts).
    await page.context().route((url) => url.pathname.startsWith('/api/'), async (route) => { // on the whole browser, so a new tab (a photo, the report) is served by the fake API too
      const path = new URL(route.request().url()).pathname
      if (session.networkDown) return route.abort('internetdisconnected') // as if there were no signal at all: the request itself fails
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
      const payoutPath = /^\/api\/payouts(?:\/(summary|jobs|pay|history|\d+))?(?:\/(receipt|void|\d+))?$/.exec(path)
      if (payoutPath) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the business owner can see or change payouts.' } })
        const method = route.request().method()
        if (session.payoutsDelayMs) await new Promise((r) => setTimeout(r, session.payoutsDelayMs))
        if (session.payoutsStatus !== 200) return route.fulfill({ status: session.payoutsStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const params = new URL(route.request().url()).searchParams
        const [first, second] = [payoutPath[1], payoutPath[2]]
        const unpaid = (techId: number) => session.payJobs.filter((j) => j.technician_id === techId && j.payout_id === null)
        const sum = (amounts: string[]) => asText(amounts.reduce((total, a) => total + hundredths(a), 0n))
        const detailOf2 = (p: FakePayout) => ({
          payout_id: p.id, receipt_number: p.receipt_number, technician_id: p.technician_id, technician_name: session.payTechs.find((t) => t.id === p.technician_id)!.name, jobs: p.job_ids.length,
          total: sum(Object.values(p.amounts)), paid_at: p.paid_at, voided_at: p.voided_at, paid_by_name: 'Asha Patel', voided_by_name: p.voided_at ? 'Asha Patel' : null,
          items: p.job_ids.map((id) => ({ job_id: id, customer_name: session.payJobs.find((j) => j.job_id === id)!.customer_name, completed_at: session.payJobs.find((j) => j.job_id === id)!.completed_at, amount: p.amounts[id]! })),
          business: { name: 'Shah Pest Control', phone: null, address: null, upi_id: null, warranty_terms: null },
        })
        if (first === 'summary' && method === 'GET') {
          return route.fulfill({ json: session.payTechs.map((t) => {
            const mine = session.payJobs.filter((j) => j.technician_id === t.id)
            const owed = mine.filter((j) => j.payout_id === null)
            const paid = mine.filter((j) => j.payout_id !== null)
            return { technician_id: t.id, name: t.name, is_active: t.is_active, unpaid_jobs: owed.length, unpaid_total: sum(owed.map((j) => j.technician_cut)), paid_jobs: paid.length, paid_total: sum(paid.map((j) => j.technician_cut)), unpaid_jobs_with_no_pay_set: owed.filter((j) => hundredths(j.technician_cut) === 0n).length }
          }) })
        }
        if (first === 'jobs' && !second && method === 'GET') {
          const tech = Number(params.get('technician_id'))
          if (!session.payTechs.some((t) => t.id === tech)) return route.fulfill({ status: 404, json: { detail: 'Technician not found.' } })
          return route.fulfill({ json: unpaid(tech).slice(0, Number(params.get('limit') ?? 100)).map((j) => ({ job_id: j.job_id, completed_at: j.completed_at, customer_name: j.customer_name, technician_cut: j.technician_cut, technician_paid_at: null })) })
        }
        if (first === 'jobs' && second && method === 'PATCH') {
          const job = session.payJobs.find((j) => String(j.job_id) === second)
          if (!job) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } })
          if (job.payout_id !== null) return route.fulfill({ status: 409, json: { detail: 'This job is already paid out. Void the payout first.' } })
          const body = route.request().postDataJSON() as { technician_cut: string }
          session.payoutActions.push(`correct ${job.job_id} ${body.technician_cut}`)
          job.technician_cut = body.technician_cut
          return route.fulfill({ json: { job_id: job.job_id, completed_at: job.completed_at, customer_name: job.customer_name, technician_cut: job.technician_cut, technician_paid_at: null } })
        }
        if (first === 'pay' && method === 'POST') {
          const body = route.request().postDataJSON() as { technician_id: number; job_ids: number[]; expected_total?: string }
          session.payoutActions.push(`pay ${body.technician_id} ${[...body.job_ids].sort((a, b) => a - b).join(',')} ${body.expected_total ?? ''}`)
          if (!session.payTechs.some((t) => t.id === body.technician_id)) return route.fulfill({ status: 404, json: { detail: 'Technician not found.' } })
          const rows = body.job_ids.map((id) => session.payJobs.find((j) => j.job_id === id && j.technician_id === body.technician_id && j.payout_id === null))
          if (rows.some((r) => !r)) return route.fulfill({ status: 409, json: { detail: 'Some of those jobs are not completed, are not this technician\'s, or are already paid. Nothing was changed.' } })
          const total = sum(rows.map((r) => r!.technician_cut))
          if (body.expected_total !== undefined && body.expected_total !== total) return route.fulfill({ status: 409, json: { detail: 'The jobs add up to a different amount than expected. Nothing was changed.' } })
          const made: FakePayout = { id: 70 + session.payouts.length, receipt_number: `PAY-${String(session.payouts.length + 1).padStart(5, '0')}`, technician_id: body.technician_id, paid_at: '2026-12-21T12:00:00Z', voided_at: null, job_ids: [...body.job_ids].sort((a, b) => a - b), amounts: Object.fromEntries(rows.map((r) => [r!.job_id, r!.technician_cut])) }
          session.payouts.push(made)
          for (const r of rows) r!.payout_id = made.id
          return route.fulfill({ status: 201, json: { payout_id: made.id, receipt_number: made.receipt_number, technician_id: made.technician_id, jobs: made.job_ids.length, total } })
        }
        if (first === 'history' && method === 'GET') {
          const offset = Number(params.get('offset') ?? 0)
          const limit = Number(params.get('limit') ?? 50)
          return route.fulfill({ json: [...session.payouts].reverse().slice(offset, offset + limit).map((p) => { const d = detailOf2(p); return { payout_id: d.payout_id, receipt_number: d.receipt_number, technician_id: d.technician_id, technician_name: d.technician_name, jobs: d.jobs, total: d.total, paid_at: d.paid_at, voided_at: d.voided_at } }) })
        }
        const one = session.payouts.find((p) => String(p.id) === first)
        if (first && /^\d+$/.test(first)) {
          if (!one) return route.fulfill({ status: 404, json: { detail: 'Payout not found.' } })
          if (!second && method === 'GET') return route.fulfill({ json: detailOf2(one) })
          if (second === 'receipt' && method === 'GET') {
            session.receiptsOpened.push(one.id)
            return route.fulfill({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': "default-src 'none'" }, body: `<!DOCTYPE html><html lang="en"><head><title>Receipt</title></head><body><h1>PAYOUT RECEIPT</h1><p>${one.receipt_number}</p>${one.voided_at ? '<p>VOID</p>' : ''}</body></html>` })
          }
          if (second === 'void' && method === 'POST') {
            session.payoutActions.push(`void ${one.id}`)
            if (one.voided_at) return route.fulfill({ status: 409, json: { detail: 'This payout is already voided.' } })
            one.voided_at = '2026-12-21T14:00:00Z'
            for (const j of session.payJobs) if (j.payout_id === one.id) j.payout_id = null
            return route.fulfill({ json: detailOf2(one) })
          }
        }
        return route.fulfill({ status: 404, json: { detail: 'Not found.' } })
      }
      if (path === '/api/reminders/settings') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Only the owner and office staff handle reminders.' } })
        if (session.remindersDelayMs) await new Promise((r) => setTimeout(r, session.remindersDelayMs))
        if (session.remindersStatus !== 200) return route.fulfill({ status: session.remindersStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const KNOWN = ['customer_name', 'business_name', 'date', 'service', 'expires_on', 'amount', 'invoice_number']
        const sample: Record<string, string> = { customer_name: 'Ramesh Shah', business_name: 'Shah Pest Control', service: 'Cockroach treatment', date: '22 Dec 2026', expires_on: '21 Jan 2027', amount: '₹3,000.00', invoice_number: 'INV-00012' }
        const fill = (text: string) => text.replace(/\{([A-Za-z_]+)\}/g, (all, name: string) => sample[name] ?? all)
        const out = () => {
          const c = session.reminderSettings
          return { ...c, placeholders: KNOWN.map((n) => `{${n}}`), confirmation_preview: fill(c.confirmation_text), warranty_preview: fill(c.warranty_text), followup_preview: fill(c.followup_text), payment_preview: fill(c.payment_text) }
        }
        if (route.request().method() === 'GET') return route.fulfill({ json: out() })
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the owner can change reminder settings.' } })
        const body = route.request().postDataJSON() as Record<string, string | number | null>
        session.settingsPatches.push(body)
        const bad = (field: string, msg: string) => route.fulfill({ status: 422, json: { detail: [{ loc: ['body', field], msg, type: 'value_error' }] } })
        for (const field of ['confirmation_text', 'warranty_text', 'followup_text', 'payment_text'] as const) {
          const v = body[field]
          if (typeof v !== 'string') continue
          if (!v.trim()) return bad(field, 'Value error, The text cannot be blank. Send null to use the built-in wording.')
          const unknown = [...new Set([...v.matchAll(/\{([A-Za-z_]+)\}/g)].map((m) => m[1]!).filter((n) => !KNOWN.includes(n)))]
          if (unknown.length) return bad(field, `Value error, Unknown blank(s): ${unknown.map((n) => `{${n}}`).join(', ')}. Allowed: ${KNOWN.map((n) => `{${n}}`).join(', ')}.`)
        }
        for (const [field, min] of [['warranty_lead_days', 1], ['followup_days', 0], ['payment_days', 0]] as const) {
          const v = body[field]
          if (typeof v === 'number' && (v < min || v > 365)) return bad(field, `Input should be between ${min} and 365`)
        }
        if (typeof body['country_code'] === 'string' && !/^[0-9]{1,3}$/.test(body['country_code'])) return bad('country_code', 'String should match pattern')
        for (const [field, value] of Object.entries(body)) (session.reminderSettings as Record<string, unknown>)[field] = value === null ? (DEFAULT_REMINDER_SETTINGS as Record<string, unknown>)[field] : value
        return route.fulfill({ json: out() })
      }
      const reminderPath = /^\/api\/reminders(?:\/(\d+)\/(sent|skip|reopen|opt-out))?$/.exec(path)
      if (reminderPath) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Only the owner and office staff handle reminders.' } })
        if (session.remindersDelayMs) await new Promise((r) => setTimeout(r, session.remindersDelayMs))
        if (session.remindersStatus !== 200) return route.fulfill({ status: session.remindersStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (!reminderPath[1]) {
          const params = new URL(route.request().url()).searchParams
          const [status, when] = [params.get('status') ?? 'pending', params.get('when') ?? 'due']
          const offset = Number(params.get('offset') ?? 0)
          const limit = Number(params.get('limit') ?? 50)
          const rows = session.reminders
            .filter((r) => status === 'all' || r.status === status)
            .filter((r) => when === 'all' || (when === 'due' ? r.due_on <= '2026-12-21' : r.due_on > '2026-12-21'))
            .sort((a, b) => a.due_on.localeCompare(b.due_on) || a.id - b.id)
          return route.fulfill({ json: rows.slice(offset, offset + limit) })
        }
        const one = session.reminders.find((r) => String(r.id) === reminderPath[1])
        if (!one) return route.fulfill({ status: 404, json: { detail: 'Reminder not found.' } })
        session.reminderActions.push(`${reminderPath[2]} ${one.id}`)
        if (reminderPath[2] === 'opt-out') {
          for (const r of session.reminders) if (r.customer.id === one.customer.id) { r.customer.whatsapp_opt_out = true; if (r.status === 'pending') r.status = 'skipped' }
          return route.fulfill({ json: one })
        }
        if (reminderPath[2] === 'reopen') {
          if (one.status === 'pending') return route.fulfill({ status: 409, json: { detail: 'This reminder is already pending.' } })
          Object.assign(one, { status: 'pending', sent_at: null })
        } else {
          if (one.status !== 'pending') return route.fulfill({ status: 409, json: { detail: 'This reminder is not pending.' } })
          if (reminderPath[2] === 'sent') Object.assign(one, { status: 'sent', sent_at: '2026-12-21T12:00:00Z' })
          else one.status = 'skipped'
        }
        return route.fulfill({ json: one })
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
      if (path === '/api/audit') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the owner can read the audit log.' } })
        session.auditQueries.push(new URL(route.request().url()).searchParams.toString())
        if (session.auditDelayMs) await new Promise((r) => setTimeout(r, session.auditDelayMs))
        if (session.auditStatus !== 200) return route.fulfill({ status: session.auditStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        const q = new URL(route.request().url()).searchParams
        const [action, userId, from, to] = ['action', 'user_id', 'date_from', 'date_to'].map((k) => q.get(k))
        const rows = session.audit
          .filter((a) => !action || a.action === action)
          .filter((a) => !userId || a.user?.id === Number(userId))
          .filter((a) => !from || a.created_at.slice(0, 10) >= from)
          .filter((a) => !to || a.created_at.slice(0, 10) <= to)
          .sort((a, b) => b.id - a.id)
        const limit = Number(q.get('limit') ?? 50)
        const offset = Number(q.get('offset') ?? 0)
        return route.fulfill({ json: rows.slice(offset, offset + limit) })
      }
      const privacyPath = /^\/api\/customers\/(\d+)\/(export|erase)$/.exec(path)
      if (privacyPath) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the business owner.' } })
        const target = session.customers.find((c) => String(c.id) === privacyPath[1])
        if (!target) return route.fulfill({ status: 404, json: { detail: 'Customer not found.' } })
        if (privacyPath[2] === 'export') {
          session.exports.push(target.id)
          if (session.exportStatus !== 200) return route.fulfill({ status: session.exportStatus, json: { detail: 'internal secret: pg_hba.conf' } })
          return route.fulfill({ json: { exported_at: '2026-12-22T10:00:00+05:30', customer: { ...target, anonymized_at: null }, jobs: [], invoices: [], reminders: [], photos: [] } })
        }
        const body = route.request().postDataJSON() as { confirm?: string }
        if (body.confirm !== 'ERASE') return route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'confirm'], msg: "Input should be 'ERASE'", type: 'literal_error' }] } })
        if (session.eraseStatus !== 200) return route.fulfill({ status: session.eraseStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (/^Erased customer #\d+$/.test(target.name)) return route.fulfill({ status: 409, json: { detail: 'This customer has already been erased.' } })
        session.erasures.push(target.id)
        Object.assign(target, { name: `Erased customer #${target.id}`, phone: '', address: null, area: null, notes: null, whatsapp_opt_out: true })
        return route.fulfill({ json: { customer_id: target.id, jobs_cleared: 2, photos_deleted: 1 } })
      }
      if (path === '/api/business') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Technicians cannot see this.' } })
        if (session.businessDelayMs) await new Promise((r) => setTimeout(r, session.businessDelayMs))
        if (session.businessStatus !== 200) return route.fulfill({ status: session.businessStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (route.request().method() === 'GET') return route.fulfill({ json: session.business })
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the owner can change these.' } })
        const body = route.request().postDataJSON() as Record<string, string | null>
        session.businessPatches.push(body)
        const bad = (field: string, msg: string) => route.fulfill({ status: 422, json: { detail: [{ loc: ['body', field], msg, type: 'value_error' }] } })
        if (Object.keys(body).length === 0) return route.fulfill({ status: 422, json: { detail: [{ loc: ['body'], msg: 'Value error, Nothing to update.', type: 'value_error' }] } })
        if ('name' in body && (body['name'] === null || !body['name'].trim())) return bad('name', 'Value error, The business name cannot be cleared.')
        if (typeof body['phone'] === 'string' && !/^\+?[0-9]{5,15}$/.test(body['phone'].replace(/[ -]/g, ''))) return bad('phone', 'Value error, Phone must be 5 to 15 digits, with an optional leading +.')
        if (typeof body['upi_id'] === 'string' && !/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9]{2,64}$/.test(body['upi_id'].trim())) return bad('upi_id', 'Value error, A UPI id looks like name@bank.')
        if (typeof body['address'] === 'string' && body['address'].length > 300) return bad('address', 'String should have at most 300 characters')
        if (typeof body['warranty_terms'] === 'string' && body['warranty_terms'].length > 1000) return bad('warranty_terms', 'String should have at most 1000 characters')
        for (const [field, value] of Object.entries(body)) {
          const tidy = typeof value === 'string' ? (field === 'phone' ? value.replace(/[ -]/g, '') : value.trim() || null) : value
          ;(session.business as Record<string, unknown>)[field] = tidy
        }
        return route.fulfill({ json: session.business })
      }
      const teamPath = /^\/api\/users(?:\/(\d+)\/(deactivate|reactivate|pay|reset-password))?$/.exec(path)
      if (teamPath) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the business owner can manage the team.' } })
        if (session.teamDelayMs) await new Promise((r) => setTimeout(r, session.teamDelayMs))
        if (session.teamStatus !== 200) return route.fulfill({ status: session.teamStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        // The same list as the real server (backend/app/security.py), so the fake refuses exactly what the real one refuses.
        const COMMON = ['password12', 'password123', 'password1234', 'passw0rd123', '1234567890', '12345678901', '0123456789', 'qwertyuiop', 'qwerty12345', 'asdfghjkl1', 'iloveyou123', 'welcome123', 'admin12345', 'letmein1234', 'abcdefghij', 'abcd123456', 'changeme123', 'pestcontrol', 'pestcontrol1', 'pestcontrol123']
        const problem = (password: string, phone: string) => {
          if (new Set(password).size < 4) return 'That password is too simple. Mix more different characters.'
          if (COMMON.includes(password.toLowerCase())) return 'That password is too common. Choose something harder to guess.'
          const digits = phone.replace(/\D/g, '')
          if (digits.length >= 7 && password.replace(/\D/g, '').includes(digits)) return 'The password must not contain your phone number.'
          return null
        }
        const bad = (field: string, msg: string) => route.fulfill({ status: 422, json: { detail: [{ loc: ['body', field], msg, type: 'value_error' }] } })
        if (!teamPath[1]) {
          if (route.request().method() === 'GET') return route.fulfill({ json: [...session.team].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id) })
          const body = route.request().postDataJSON() as { name: string; phone: string; password: string; role: string; job_cut: string }
          session.teamPosts.push({ ...body, password: '(hidden)' }) // the test log never keeps a password
          if (!body.name.trim()) return bad('name', 'Value error, Name cannot be blank.')
          if (body.password.length < 10) return bad('password', 'String should have at least 10 characters')
          if (!['staff', 'technician'].includes(body.role)) return bad('role', "Input should be 'staff' or 'technician'")
          if (body.role !== 'technician' && Number(body.job_cut) !== 0) return bad('job_cut', 'Value error, Only technicians have a per-job pay.')
          if (!/^\d+\.\d{2}$/.test(body.job_cut) || Number(body.job_cut) > 1_000_000) return bad('job_cut', 'Input should be a valid decimal')
          const issue = problem(body.password, body.phone)
          if (issue) return route.fulfill({ status: 422, json: { detail: issue } })
          if (session.team.some((m) => m.phone === body.phone)) return route.fulfill({ status: 409, json: { detail: 'A user with this phone number already exists.' } })
          const made: FakeMember = { id: 100 + session.team.length, name: body.name, phone: body.phone, role: body.role as Role, is_active: true, job_cut: body.job_cut, created_at: '2026-12-22T04:00:00Z' }
          session.team.push(made)
          return route.fulfill({ status: 201, json: made })
        }
        const target = session.team.find((m) => String(m.id) === teamPath[1])
        if (!target) return route.fulfill({ status: 404, json: { detail: 'Team member not found.' } })
        const action = teamPath[2]!
        const body = (route.request().postDataJSON() ?? {}) as { job_cut?: string; new_password?: string }
        session.teamActions.push(`${action} ${target.id}${action === 'pay' ? ` ${body.job_cut}` : ''}`)
        if (action === 'deactivate') {
          if (target.id === session.user.id || target.role === 'owner') return route.fulfill({ status: 400, json: { detail: 'You cannot deactivate yourself or an owner.' } })
          target.is_active = false
        } else if (action === 'reactivate') {
          target.is_active = true
        } else if (action === 'pay') {
          if (target.role !== 'technician') return route.fulfill({ status: 400, json: { detail: 'Only technicians have a per-job pay.' } })
          if (!/^\d+\.\d{2}$/.test(body.job_cut ?? '') || Number(body.job_cut) > 1_000_000) return bad('job_cut', 'Input should be a valid decimal')
          target.job_cut = body.job_cut as string
        } else {
          if (target.role === 'owner') return route.fulfill({ status: 400, json: { detail: 'An owner changes their own password.' } })
          const password = body.new_password ?? ''
          if (password.length < 10) return bad('new_password', 'String should have at least 10 characters')
          const issue = problem(password, target.phone)
          if (issue) return route.fulfill({ status: 422, json: { detail: issue } })
          session.teamPasswords.push(`${target.id}:${password.length}`) // only the length is kept
          return route.fulfill({ json: { status: 'password reset' } })
        }
        return route.fulfill({ json: target })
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
      const billOf = (inv: FakeInvoice) => {
        const job = session.jobs.find((j) => j.id === inv.job_id)!
        const detail = detailOf(job) as unknown as { items: { service_id: number; service_name: string; area_sqft: string; rate_per_sqft: string; amount: string; warranty_months: number }[] }
        return {
          ...inv, service_completed_at: '2026-12-21T09:00:00Z', customer: { id: job.customer.id, name: job.customer.name, phone: job.customer.phone, address: '12, Shyamal Society', area: job.customer.area },
          items: detail.items.map((i) => ({ ...i, warranty_ends_on: i.warranty_months > 0 ? '2028-12-21' : null })),
          business: { name: 'Shah Pest Control', phone: null, address: null, upi_id: null, warranty_terms: null },
        }
      }
      const summaryOf = (inv: FakeInvoice) => ({ ...inv, customer_name: session.jobs.find((j) => j.id === inv.job_id)!.customer.name })
      const makeBill = /^\/api\/jobs\/([^/]+)\/invoice$/.exec(path)
      if (makeBill && route.request().method() === 'POST') {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        const job = session.jobs.find((j) => String(j.id) === makeBill[1])
        if (!job) return route.fulfill({ status: 404, json: { detail: 'Job not found.' } })
        session.invoiceActions.push(`make ${job.id}`)
        if (session.invoicesDelayMs) await new Promise((r) => setTimeout(r, session.invoicesDelayMs))
        if (session.invoicesStatus !== 200) return route.fulfill({ status: session.invoicesStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (job.status !== 'completed') return route.fulfill({ status: 409, json: { detail: 'Only a completed job can be invoiced.' } })
        if (session.invoices.some((i) => i.job_id === job.id)) return route.fulfill({ status: 409, json: { detail: 'This job already has an invoice.' } })
        const made: FakeInvoice = { id: 9 + session.invoices.length, invoice_number: `INV-${String(session.invoices.length + 1).padStart(5, '0')}`, status: 'unpaid', amount: job.total_amount, issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: job.id }
        session.invoices.push(made)
        return route.fulfill({ status: 201, json: billOf(made) })
      }
      const billRoute = /^\/api\/invoices(?:\/(\d+)(\/pay|\/undo-payment|\/bill)?)?$/.exec(path)
      if (billRoute) {
        if (!session.user) return route.fulfill({ status: 401, json: { detail: 'Not authenticated.' } })
        if (session.user.role === 'technician') return route.fulfill({ status: 403, json: { detail: 'Forbidden.' } })
        if (session.invoicesDelayMs && route.request().method() === 'GET') await new Promise((r) => setTimeout(r, session.invoicesDelayMs))
        if (session.invoicesStatus !== 200 && route.request().method() === 'GET' && billRoute[2] !== '/bill') return route.fulfill({ status: session.invoicesStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (!billRoute[1]) {
          const params = new URL(route.request().url()).searchParams
          const jobId = params.get('job_id')
          const status = params.get('status')
          const limit = Number(params.get('limit') ?? 50)
          const q = (params.get('q') ?? '').trim().toLowerCase()
          const offset = Number(params.get('offset') ?? 0)
          session.billSearches.push(q)
          const rows = [...session.invoices].reverse().filter((i) => (!jobId || String(i.job_id) === jobId) && (!status || i.status === status)
            && (!q || i.invoice_number.toLowerCase().includes(q) || summaryOf(i).customer_name.toLowerCase().includes(q)))
          return route.fulfill({ json: rows.slice(offset, offset + limit).map(summaryOf) })
        }
        const inv = session.invoices.find((i) => String(i.id) === billRoute[1])
        if (!inv) return route.fulfill({ status: 404, json: { detail: 'Invoice not found.' } })
        if (!billRoute[2]) return route.fulfill({ json: billOf(inv) })
        if (billRoute[2] === '/bill') {
          session.billsOpened.push(inv.id)
          return route.fulfill({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': "default-src 'none'" }, body: `<!DOCTYPE html><html lang="en"><head><title>Bill</title></head><body><h1>INVOICE</h1><p>${inv.invoice_number}</p></body></html>` })
        }
        const body = route.request().method() === 'POST' ? ((route.request().postDataJSON() ?? {}) as { payment_method?: 'cash' | 'upi' | 'other' }) : {}
        if (billRoute[2] === '/pay') {
          session.invoiceActions.push(`pay ${inv.id} ${body.payment_method}`)
          if (session.invoicesDelayMs) await new Promise((r) => setTimeout(r, session.invoicesDelayMs))
          if (session.invoicesStatus !== 200) return route.fulfill({ status: session.invoicesStatus, json: { detail: 'internal secret: pg_hba.conf' } })
          if (inv.status === 'paid') return route.fulfill({ status: 409, json: { detail: 'This invoice is already paid.' } })
          Object.assign(inv, { status: 'paid', paid_at: '2026-12-21T12:00:00Z', payment_method: body.payment_method ?? 'other' })
          return route.fulfill({ json: billOf(inv) })
        }
        if (session.user.role !== 'owner') return route.fulfill({ status: 403, json: { detail: 'Only the owner can do this.' } })
        session.invoiceActions.push(`undo ${inv.id}`)
        if (session.invoicesDelayMs) await new Promise((r) => setTimeout(r, session.invoicesDelayMs))
        if (session.invoicesStatus !== 200) return route.fulfill({ status: session.invoicesStatus, json: { detail: 'internal secret: pg_hba.conf' } })
        if (inv.status !== 'paid') return route.fulfill({ status: 409, json: { detail: 'This invoice is not paid.' } })
        Object.assign(inv, { status: 'unpaid', paid_at: null, payment_method: null })
        return route.fulfill({ json: billOf(inv) })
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
          if (acting[2] === 'confirm') for (const r of session.reminders) if (r.job_id === found.id && r.kind === 'job_confirmation' && r.status === 'pending') r.status = 'skipped' // no need to ask someone who already said yes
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
        if (path === '/api/warranties' && !params.has('customer_id')) {
          // The lookup: the same search, filters, order and paging as the real server.
          session.warrantyQueries.push(params.toString())
          if (session.warrantiesDelayMs) await new Promise((r) => setTimeout(r, session.warrantiesDelayMs))
          const q = (params.get('q') ?? '').trim()
          // eslint-disable-next-line no-control-regex
          if (q.length > 100 || /[\u0000-\u001f]/.test(q)) return route.fulfill({ status: 422, json: { detail: 'Invalid search.' } })
          const status = params.get('status') ?? 'all'
          const lower = q.toLowerCase()
          const digits = q.replace(/[ -]/g, '')
          const matching = session.warranties
            .filter((w) => !q || [w.customer.name, w.customer.area, w.customer.address].some((v) => v?.toLowerCase().includes(lower)) || w.customer.phone.includes(digits))
            .filter((w) => status === 'all' || (status === 'covered' && w.status !== 'expired') || (status === 'expiring' && w.status === 'expiring') || (status === 'expired' && w.status === 'expired'))
          const ordered = [...matching].sort((a, b) => (status === 'expiring' ? a.warranty_ends_on.localeCompare(b.warranty_ends_on) : 0) || b.warranty_ends_on.localeCompare(a.warranty_ends_on) || a.job_id - b.job_id)
          const limit = Number(params.get('limit') ?? 50)
          const offset = Number(params.get('offset') ?? 0)
          return route.fulfill({ json: ordered.slice(offset, offset + limit) })
        }
        const rows = path === '/api/warranties' ? session.warranties.filter((w) => w.customer.id === wanted) : (() => {
          // The same filters and order as the real server: soonest first, no date last, then by id; 50 a page by default.
          const [status, from, to, tech, confirmed, invoiced] = ['status', 'date_from', 'date_to', 'technician_id', 'confirmed', 'invoiced'].map((key) => params.get(key))
          const matching = session.jobs
            .filter((j) => !params.has('customer_id') || j.customer.id === wanted)
            .filter((j) => !status || j.status === status)
            .filter((j) => !from || (j.scheduled_date !== null && j.scheduled_date >= from))
            .filter((j) => !to || (j.scheduled_date !== null && j.scheduled_date <= to))
            .filter((j) => !tech || j.technician?.id === Number(tech))
            .filter((j) => confirmed === null || j.customer_confirmed === (confirmed === 'true'))
            .filter((j) => invoiced === null || session.invoices.some((i) => i.job_id === j.id) === (invoiced === 'true')) // has a bill, or none yet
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
