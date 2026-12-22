import { expect, test, type Page } from '@playwright/test'

const BASE = `http://localhost:${process.env['E2E_PORT'] ?? 5173}`
const acct = (name: string) => ({ phone: process.env[`REAL_${name}_PHONE`]!, password: process.env[`REAL_${name}_PASSWORD`]! })

type Reply = { status: number; json: any } // eslint-disable-line @typescript-eslint/no-explicit-any

/** Calls the real API from inside the page, exactly as the app does (same address, the session cookie, the Origin header). */
async function api(page: Page, method: string, path: string, body?: unknown): Promise<Reply> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api${path}`, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
      const json = await response.json().catch(() => null)
      return { status: response.status, json }
    },
    { method, path, body },
  )
}

async function signIn(page: Page, who: string) {
  const { phone, password } = acct(who)
  await page.goto('/login')
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await answered
  await page.waitForURL((url) => url.pathname !== '/login')
}

const cents = (amount: string) => BigInt(amount.replace('.', '')) * (amount.includes('.') ? 1n : 100n)
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const digitsOf = (text: string) => text.replace(/[₹,]/g, '')

test('the overview shows exactly what the server counts, with real jobs, a real bill and real technician pay', async ({ page, browser }) => {
  // ---- the owner sets things up through the real API -------------------------------------------------------------
  await signIn(page, 'B')
  const before = (await api(page, 'GET', '/overview')).json
  const team = (await api(page, 'GET', '/users')).json as { id: number; role: string }[]
  const technician = team.find((u) => u.role === 'technician')!
  expect((await api(page, 'PATCH', `/users/${technician.id}/pay`, { job_cut: '150.00' })).status).toBe(200) // used by jobs assigned from now on

  const unique = `${test.info().project.name}-${Date.now()}` // the same business is used by both screen sizes in turn
  const made = async (reply: Promise<Reply>, expected: number) => {
    const r = await reply
    expect(r.status, `setup call failed: ${JSON.stringify(r.json)}`).toBe(expected)
    return r.json
  }
  const service = await made(api(page, 'POST', '/services', { name: `Browser test cockroach ${unique}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Browser Test Customer ${unique}`, phone: `9${String(Date.now()).slice(-9)}` }), 201)
  const lines = [{ service_id: service.id, area_sqft: '400' }] // 400 sq ft x 2.50 = 1000.00
  const today: string = before.today
  const jobToday = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, technician_id: technician.id, scheduled_date: today }), 201)
  await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, technician_id: technician.id, scheduled_date: addDays(today, 1) }), 201)

  // ---- the technician finishes today's job (their own session, a separate browser profile) ---------------------------
  const techContext = await browser.newContext()
  const techPage = await techContext.newPage()
  await techPage.goto(`${BASE}/login`)
  const t = acct('T')
  await techPage.getByLabel('Phone number').fill(t.phone)
  await techPage.getByLabel('Password', { exact: true }).fill(t.password)
  await techPage.getByRole('button', { name: 'Sign in' }).click()
  await expect(techPage).toHaveURL(/\/today$/)
  expect((await api(techPage, 'POST', `/my/jobs/${jobToday.id}/complete`, {})).status).toBe(200)
  // The server refuses the overview to a technician, whatever the app shows.
  expect((await api(techPage, 'GET', '/overview')).status).toBe(403)
  await techContext.close()

  // ---- the owner bills it ----------------------------------------------------------------------------------------
  const invoice = await api(page, 'POST', `/jobs/${jobToday.id}/invoice`, {})
  expect(invoice.status, JSON.stringify(invoice.json)).toBe(201)

  // ---- the screen must now show exactly what the server says ----------------------------------------------------
  await page.goto('/')
  const after = (await api(page, 'GET', '/overview')).json
  expect(after.jobs_tomorrow - before.jobs_tomorrow).toBe(1)
  expect(after.unconfirmed_tomorrow - before.unconfirmed_tomorrow).toBe(1)
  expect(after.unpaid_invoices - before.unpaid_invoices).toBe(1)
  expect(cents(after.unpaid_total) - cents(before.unpaid_total)).toBe(100000n) // 1000.00
  expect(after.technicians_owed_jobs - before.technicians_owed_jobs).toBe(1)
  expect(cents(after.technicians_owed_total) - cents(before.technicians_owed_total)).toBe(15000n) // 150.00

  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: new RegExp(`^${after.jobs_today} visits? today`) })).toBeVisible()
  await expect(main.getByRole('link', { name: new RegExp(`^${after.jobs_tomorrow} visits? tomorrow$`) })).toBeVisible()
  await expect(main.getByRole('link', { name: new RegExp(`^${after.unconfirmed_tomorrow} visits? tomorrow not confirmed`) })).toBeVisible()
  const unpaid = main.getByRole('link', { name: new RegExp(`^${after.unpaid_invoices} unpaid bills?`) })
  await expect(unpaid).toBeVisible()
  expect(digitsOf((await unpaid.textContent())!)).toContain(after.unpaid_total) // the same digits the server sent
  const owed = main.getByRole('link', { name: /owed to technicians/ })
  expect(digitsOf((await owed.textContent())!)).toContain(after.technicians_owed_total)
  await expect(owed).toContainText(`For ${after.technicians_owed_jobs} finished job`)
})

test('staff get the same overview from the real server, without the technician-pay numbers', async ({ page }) => {
  await signIn(page, 'S')
  const reply = await api(page, 'GET', '/overview')
  expect(reply.status).toBe(200)
  expect(reply.json.technicians_owed_total).toBeNull()
  expect(reply.json.technicians_owed_jobs).toBeNull()
  await page.goto('/')
  await expect(page.getByRole('main').getByRole('link', { name: /visits? today/ })).toBeVisible()
  await expect(page.getByText('Technician pay')).toHaveCount(0)
  await expect(page.getByText(/owed to technicians/)).toHaveCount(0)
})

test('the overview is for the office: sign-out and a signed-out request are refused by the server', async ({ page }) => {
  await page.goto('/login')
  expect((await api(page, 'GET', '/overview')).status).toBe(401) // nobody signed in
})
