import { expect, test, type Browser, type Page } from '@playwright/test'

import { api, completeAsTechnician, freshPhone, made, signIn, signInWith } from './support'

const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const main = (page: Page) => page.getByRole('main')
const entries = (page: Page) => main(page).getByRole('listitem')
const PASSWORD = 'kfmq-7xtn-hpwa'
const base = () => `http://localhost:${process.env['E2E_PORT'] ?? 5173}`

type Entry = { id: number; action: string; entity: string | null; entity_id: number | null; detail: Record<string, unknown>; ip: string | null; user: { id: number; name: string } | null }
const audit = async (page: Page, query = ''): Promise<Entry[]> => (await api(page, 'GET', `/audit?limit=200${query}`)).json

async function newCustomer(page: Page, tag: string, extra: Record<string, unknown> = {}) {
  return made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), area: `Area${tag}`, address: `7 Lane ${tag}`, notes: `Private note ${tag}`, ...extra }), 201)
}
async function finishedJob(page: Page, browser: Browser, customerId: number, tag: string) {
  const technician = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician')
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 12 }), 201)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customerId, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: technician.id, scheduled_date: today, notes: `Job note ${tag}` }), 201)
  await completeAsTechnician(browser, job.id)
  // Give the job its pay, so this test does not leave a finished job "with no pay set" in the shared business (the payouts tests count those).
  await made(api(page, 'PATCH', `/payouts/jobs/${job.id}`, { technician_cut: '100.00' }), 200)
  return job
}

test('the log shows real entries as sentences with links to what they were about, and the screen agrees with the server', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  await page.goto('/more/activity?action=customer_created')
  const mine = entries(page).filter({ has: page.getByRole('link', { name: `Customer ${customer.id}`, exact: true }) })
  await expect(mine).toHaveCount(1)
  await expect(mine).toContainText(/ added a customer\./)
  await expect(mine.getByRole('link', { name: `Customer ${customer.id}` })).toHaveAttribute('href', `/customers/${customer.id}`)
  const rows = await audit(page, '&action=customer_created')
  await expect(entries(page)).toHaveCount(Math.min(rows.length, 50)) // the same number as the server holds, up to one page
  expect(rows[0]!.entity_id).toBe(customer.id) // newest first
})

test('a wrong password shows up with the person and where it came from; filtering by that person and that action finds it; the password is never in the log', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const phone = freshPhone()
  const person = await made(api(page, 'POST', '/users', { name: `Guard ${tag}`, phone, password: PASSWORD, role: 'staff', job_cut: '0.00' }), 201)
  const guess = 'wrong-guess-for-the-log-9'
  const attempt = await browser.newContext({ baseURL: base() })
  const p = await attempt.newPage()
  expect(await signInWith(p, phone, guess)).toBe(401)
  await attempt.close()

  await page.goto(`/more/activity?action=login_failed&user=${person.id}`)
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page).first()).toContainText(`A wrong password was tried for Guard ${tag}'s account.`)
  await expect(entries(page).first()).toContainText(/from \S+/) // where it came from
  await expect(main(page).getByLabel('Who did it', { exact: true })).toHaveValue(String(person.id))

  // Passwords and secrets are never recorded.
  const everything = JSON.stringify(await audit(page))
  for (const secret of [PASSWORD, guess, 'argon2', '$argon']) expect(everything, secret).not.toContain(secret)
})

test('filters by person and by day give exactly what the server gives, and "from after to" is refused in words', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  await newCustomer(page, tag)
  const me = (await api(page, 'GET', '/auth/me')).json
  const today: string = (await api(page, 'GET', '/overview')).json.today

  const byMe = await audit(page, `&user_id=${me.id}&date_from=${today}&date_to=${today}`)
  expect(byMe.length).toBeGreaterThan(0)
  await page.goto(`/more/activity?user=${me.id}&from=${today}&to=${today}`)
  await expect(entries(page)).toHaveCount(Math.min(byMe.length, 50))

  await page.goto('/more/activity?from=2030-01-02&to=2030-01-01')
  await expect(main(page).getByRole('alert')).toContainText('The "from" day is after the "to" day.')
  await page.goto('/more/activity?from=2000-01-01&to=2000-01-02')
  await expect(main(page)).toContainText('Nothing matches these filters.')
})

test('the log can only be read: nothing writes to it, and another business sees only its own', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  const mine = (await audit(page, '&action=customer_created')).find((e) => e.entity_id === customer.id)!
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect((await api(page, method, '/audit', {})).status, method).toBe(405)
  expect((await api(page, 'DELETE', `/audit/${mine.id}`)).status).toBe(404)

  const who = test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP'
  const ctx = await browser.newContext({ baseURL: base() })
  const outsider = await ctx.newPage()
  await signIn(outsider, who)
  const theirs = await audit(outsider)
  expect(theirs.map((e) => e.id)).not.toContain(mine.id)
  expect(JSON.stringify(theirs)).not.toContain(tag)
  await outsider.goto('/more/activity')
  await expect(main(outsider)).not.toContainText(tag)
  await ctx.close()
})

test('staff and technicians cannot read the log, and cannot download or erase a customer', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  for (const [who, landing] of [['S', /\/$/], ['T', /\/today$/]] as const) {
    const ctx = await browser.newContext({ baseURL: base() })
    const p = await ctx.newPage()
    await signIn(p, who)
    await p.goto('/more/activity')
    await expect(p).toHaveURL(landing)
    expect((await api(p, 'GET', '/audit')).status).toBe(403)
    expect((await api(p, 'GET', `/customers/${customer.id}/export`)).status).toBe(403)
    expect((await api(p, 'POST', `/customers/${customer.id}/erase`, { confirm: 'ERASE' })).status).toBe(403)
    if (who === 'S') {
      await p.goto(`/customers/${customer.id}`)
      await expect(main(p).getByRole('heading', { level: 1, name: `Cust ${tag}` })).toBeVisible()
      await expect(main(p).getByRole('region', { name: 'Their personal data' })).toHaveCount(0)
    }
    await ctx.close()
  }
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json.name).toBe(`Cust ${tag}`) // untouched
})

test('"Download their data" gives a file holding exactly what the server holds about them, without technician pay', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  const job = await finishedJob(page, browser, customer.id, tag)
  await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)

  await page.goto(`/customers/${customer.id}`)
  const [download] = await Promise.all([page.waitForEvent('download'), main(page).getByRole('button', { name: 'Download their data' }).click()])
  expect(download.suggestedFilename()).toBe(`customer-${customer.id}-data.json`)
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer)
  const file = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const server = (await api(page, 'GET', `/customers/${customer.id}/export`)).json
  expect({ ...file, exported_at: 0 }).toEqual({ ...server, exported_at: 0 }) // the same content
  expect(file.customer).toMatchObject({ name: `Cust ${tag}`, notes: `Private note ${tag}`, address: `7 Lane ${tag}` })
  expect(file.jobs).toHaveLength(1)
  expect(file.invoices).toHaveLength(1)
  expect(JSON.stringify(file)).not.toContain('technician_cut') // technician pay is not the customer's data
  await expect(main(page).getByText(/Downloaded customer-\d+-data\.json/)).toBeVisible()
})

test('erasing through the screen: needs the exact word, replaces their details everywhere, clears job notes, skips reminders, keeps jobs and bills, is recorded in the log, and cannot be repeated', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  const job = await finishedJob(page, browser, customer.id, tag)
  const invoice = await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)

  // The wrong word is refused by the server too, and nothing changes.
  expect((await api(page, 'POST', `/customers/${customer.id}/erase`, { confirm: 'erase' })).status).toBe(422)
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json.name).toBe(`Cust ${tag}`)

  await page.goto(`/customers/${customer.id}`)
  await main(page).getByRole('button', { name: 'Erase their personal data' }).click()
  const erase = main(page).getByRole('button', { name: 'Erase for good' })
  await expect(erase).toBeDisabled()
  await main(page).getByLabel('Type ERASE to confirm', { exact: true }).fill('ERASE')
  await erase.click()
  await expect(main(page).getByText(/^Erased for good\. 1 job cleared, 0 photos deleted\./)).toBeVisible()
  await expect(main(page).getByRole('heading', { level: 1, name: `Erased customer #${customer.id}` })).toBeVisible()
  await expect(main(page).getByText(/personal details were erased at their request/)).toBeVisible()
  await expect(main(page).getByRole('region', { name: 'Their personal data' })).toHaveCount(0)
  await expect(main(page)).not.toContainText(`Cust ${tag}`)
  await expect(main(page)).not.toContainText(`Lane ${tag}`)
  await expect(main(page)).not.toContainText(`Private note ${tag}`)

  const now = (await api(page, 'GET', `/customers/${customer.id}`)).json
  expect(now).toMatchObject({ name: `Erased customer #${customer.id}`, phone: '', address: null, area: null, notes: null, whatsapp_opt_out: true })
  expect((await api(page, 'GET', `/jobs/${job.id}`)).json.notes).toBeNull() // the notes on their jobs are gone
  expect((await api(page, 'GET', `/jobs/${job.id}`)).json.status).toBe('completed') // the job stays
  const bill = (await api(page, 'GET', `/invoices/${invoice.id}`)).json
  expect(bill.amount).toBe(invoice.amount) // the bill stays, with its amount
  expect(JSON.stringify(bill)).not.toContain(`Cust ${tag}`)
  const pending = (await api(page, 'GET', '/reminders?status=pending&when=all&limit=100')).json.filter((r: { customer: { id: number } }) => r.customer.id === customer.id)
  expect(pending).toEqual([])

  // Everywhere else the old name is gone: the customer list, the search, the warranty lookup.
  await page.goto(`/customers?q=${encodeURIComponent(`Cust ${tag}`)}`)
  await expect(main(page)).toContainText(`No customers match`)
  await page.goto(`/more/warranties?q=${encodeURIComponent(`Cust ${tag}`)}`)
  await expect(main(page)).toContainText('warranties found for')

  // The log records it, with the person and what was cleared, and the entry leads back to the customer.
  await page.goto('/more/activity?action=customer_erased')
  const entry = entries(page).filter({ has: page.getByRole('link', { name: `Customer ${customer.id}`, exact: true }) })
  await expect(entry).toHaveCount(1)
  await expect(entry).toContainText("erased a customer's personal data (1 job cleared, 0 photos deleted).")
  expect(JSON.stringify(await audit(page))).not.toContain(`Cust ${tag}`) // the log never held their name

  // A second time is refused in words.
  const again = await api(page, 'POST', `/customers/${customer.id}/erase`, { confirm: 'ERASE' })
  expect(again.status).toBe(409)
  expect(again.json.detail).toBe('This customer has already been erased.')
})

test('another business cannot download or erase this customer; nothing changes', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  const who = test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP'
  const ctx = await browser.newContext({ baseURL: base() })
  const outsider = await ctx.newPage()
  await signIn(outsider, who)
  expect((await api(outsider, 'GET', `/customers/${customer.id}/export`)).status).toBe(404)
  expect((await api(outsider, 'POST', `/customers/${customer.id}/erase`, { confirm: 'ERASE' })).status).toBe(404)
  await outsider.goto(`/customers/${customer.id}`)
  await expect(main(outsider).getByRole('heading', { name: /not found/i })).toBeVisible()
  await ctx.close()
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json).toMatchObject({ name: `Cust ${tag}`, notes: `Private note ${tag}` })
})
