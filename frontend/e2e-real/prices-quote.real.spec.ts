import { expect, test, type Page } from '@playwright/test'

import { acct, api, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const rows = (page: Page) => main(page).getByRole('list').getByRole('listitem')
const price = (page: Page) => main(page).getByRole('region', { name: 'Price' })
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`

async function addViaForm(page: Page, name: string, rate: string, months = '24', pest = 'cockroach') {
  await page.goto('/prices/new')
  await main(page).getByLabel('Service name').fill(name)
  await main(page).getByRole('combobox', { name: 'What it treats' }).selectOption(pest)
  await main(page).getByLabel('Price per square foot').fill(rate)
  await main(page).getByLabel('Warranty (months)').fill(months)
  await main(page).getByRole('button', { name: 'Save service' }).click()
}

async function quoteViaScreen(page: Page, serviceId: number, sqft: string, line = 0) {
  await main(page).getByRole('combobox', { name: /^Service/ }).nth(line).selectOption(String(serviceId))
  await main(page).getByLabel('Area (square feet)').nth(line).fill(sqft)
}

test('adds a real service through the form: exact rate saved, listed, and a duplicate name is refused', async ({ page }) => {
  const name = `Cockroach ${unique()}`
  await signIn(page, 'B')
  await addViaForm(page, name, '2.5', '24')
  await expect(page).toHaveURL(/\/prices$/)
  await expect(main(page).getByRole('status').filter({ hasText: `Saved ${name}.` })).toBeVisible()
  await expect(rows(page).filter({ hasText: name })).toContainText('₹2.50 per sq ft · Cockroach')

  const saved = (await api(page, 'GET', '/services')).json.find((s: { name: string }) => s.name === name)
  expect(saved.rate_per_sqft).toBe('2.50') // exact text, never 2.5 or 2.4999999
  expect(saved.warranty_months).toBe(24)

  await addViaForm(page, name, '3', '12') // the same name again
  await expect(main(page).getByText('You already have a service with that name.')).toBeVisible()
  expect((await api(page, 'GET', '/services')).json.filter((s: { name: string }) => s.name === name)).toHaveLength(1)
})

test('changing a price records who changed it and what from and to, and existing jobs keep the price they were made with', async ({ page }) => {
  const name = `Termite ${unique()}`
  await signIn(page, 'B')
  const service = await made(api(page, 'POST', '/services', { name, pest_type: 'termite', rate_per_sqft: '2.50', warranty_months: 12 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${name}`, phone: `9${String(Date.now()).slice(-6)}${String(Math.floor(Math.random() * 900) + 100)}` }), 201)
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '400' }] }), 201)
  expect(job.total_amount).toBe('1000.00') // 400 sq ft at 2.50

  await page.goto(`/prices/${service.id}/edit`)
  await main(page).getByLabel('Price per square foot').fill('3')
  await expect(main(page).getByRole('note')).toContainText('Quotes and jobs that already exist keep the price they were made with.')
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(/\/prices$/)

  expect((await api(page, 'GET', '/services')).json.find((s: { id: number }) => s.id === service.id).rate_per_sqft).toBe('3.00')
  // The promise the screen made, proved: the job made before the change keeps its old price.
  const after = (await api(page, 'GET', `/jobs/${job.id}`)).json
  expect(after.total_amount).toBe('1000.00')
  expect(after.items[0].rate_per_sqft).toBe('2.50')
  // And it is on the record.
  const audit = (await api(page, 'GET', `/audit?action=service_rate_changed&entity=service&entity_id=${service.id}`)).json
  expect(audit).toHaveLength(1)
  expect(audit[0].detail).toEqual({ from: '2.50', to: '3.00' })
  expect(audit[0].user.name).toBeTruthy()
  // New quotes use the new price.
  await page.goto('/quote')
  await quoteViaScreen(page, service.id, '400')
  await expect(price(page)).toContainText('Total to tell the customer₹1,200.00')
})

test('the calculator shows exactly what the server works out, including half-paisa rounding and sums of rounded lines', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const a = await made(api(page, 'POST', '/services', { name: `Round A ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 6 }), 201)
  const b = await made(api(page, 'POST', '/services', { name: `Round B ${tag}`, pest_type: 'other', rate_per_sqft: '0.99', warranty_months: 0 }), 201)
  await page.goto('/quote')

  for (const [sqft, expected] of [['0.01', '0.03'], ['0.02', '0.05'], ['850.5', '2126.25'], ['33.33', '83.33'], ['1200', '3000.00'], ['50000', '125000.00']] as const) {
    await quoteViaScreen(page, a.id, sqft)
    const serverSays = (await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: a.id, area_sqft: sqft }] })).json
    expect(serverSays.total, `server total for ${sqft}`).toBe(expected)
    const shown = Number(serverSays.total).toLocaleString('en-IN', { minimumFractionDigits: 2 })
    await expect(price(page)).toContainText(`Total to tell the customer₹${shown}`)
  }

  // Two lines: the total is the sum of the ROUNDED lines (0.01 x 2.50 -> 0.03, 0.03 x 0.99 -> 0.03), so it adds up on the bill.
  await quoteViaScreen(page, a.id, '0.01')
  await page.getByRole('button', { name: 'Add another service' }).click()
  await quoteViaScreen(page, b.id, '0.03', 1)
  const both = (await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: a.id, area_sqft: '0.01' }, { service_id: b.id, area_sqft: '0.03' }] })).json
  expect(both.lines.map((l: { amount: string }) => l.amount)).toEqual(['0.03', '0.03'])
  expect(both.total).toBe('0.06')
  await expect(price(page)).toContainText('Total to tell the customer₹0.06')
})

test('a switched-off service leaves new quotes, but old jobs still read fine', async ({ page }) => {
  const name = `Old ${unique()}`
  await signIn(page, 'B')
  const service = await made(api(page, 'POST', '/services', { name, pest_type: 'rodent', rate_per_sqft: '1.00', warranty_months: 0 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${name}`, phone: `9${String(Date.now()).slice(-6)}${String(Math.floor(Math.random() * 900) + 100)}` }), 201)
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }] }), 201)

  await page.goto(`/prices/${service.id}/edit`)
  await main(page).getByRole('checkbox', { name: /Sold now/ }).uncheck()
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(/\/prices$/)
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0)
  await main(page).getByRole('checkbox', { name: 'Show services that are switched off' }).check()
  await expect(rows(page).filter({ hasText: name })).toContainText('Switched off')

  await page.goto('/quote')
  await expect(main(page).getByRole('combobox', { name: 'Service' }).getByRole('option', { name: new RegExp(name) })).toHaveCount(0)
  expect((await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: service.id, area_sqft: '10' }] })).status).toBe(404) // the server agrees
  expect((await api(page, 'GET', `/jobs/${job.id}`)).json.items[0].service_name).toBe(name) // the old job still reads fine
})

test('the server refuses bad prices and quotes itself, with no crash', async ({ page }) => {
  const name = `Bad ${unique()}`
  await signIn(page, 'B')
  const post = (body: Record<string, unknown>) => api(page, 'POST', '/services', { name, pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0, ...body })
  expect((await post({ rate_per_sqft: '1000.01' })).status).toBe(422)
  expect((await post({ rate_per_sqft: '-1' })).status).toBe(422)
  expect((await post({ rate_per_sqft: '1.005' })).status).toBe(422)
  expect((await post({ warranty_months: 121 })).status).toBe(422)
  expect((await post({ name: 'Bad\u0000Name' })).status).toBe(422)
  expect((await post({ name: '   ' })).status).toBe(422)
  expect((await post({ pest_type: 'ants' })).status).toBe(422)
  const ok = await made(post({}), 201)
  const quote = (lines: unknown) => api(page, 'POST', '/quotes/calculate', { lines })
  expect((await quote([{ service_id: ok.id, area_sqft: '0' }])).status).toBe(422)
  expect((await quote([{ service_id: ok.id, area_sqft: '50000.01' }])).status).toBe(422)
  expect((await quote([{ service_id: ok.id, area_sqft: 'abc' }])).status).toBe(422)
  expect((await quote([])).status).toBe(422)
  expect((await quote(Array.from({ length: 21 }, () => ({ service_id: ok.id, area_sqft: '1' })))).status).toBe(422)
  expect((await quote([{ service_id: 999999999, area_sqft: '1' }])).status).toBe(404)
  expect((await api(page, 'PATCH', `/services/${ok.id}`, {})).status).toBe(422) // nothing to update
  expect((await api(page, 'PATCH', '/services/0', { name: 'x' })).status).toBe(422) // impossible id, refused before the database
})

test("another business's price list is invisible and untouchable", async ({ page, browser }) => {
  const tag = unique()
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  const key = test.info().project.name === 'phone' ? 'C_PHONE' : 'C_DESKTOP'
  await otherPage.goto('http://localhost:5173/login')
  await otherPage.getByLabel('Phone number').fill(acct(key).phone)
  await otherPage.getByLabel('Password', { exact: true }).fill(acct(key).password)
  await otherPage.getByRole('button', { name: 'Sign in' }).click()
  await otherPage.waitForURL((url) => url.pathname !== '/login')
  const theirs = await made(api(otherPage, 'POST', '/services', { name: `Secret ${tag}`, pest_type: 'other', rate_per_sqft: '99.00', warranty_months: 1 }), 201)

  await signIn(page, 'B')
  await page.goto('/prices')
  await main(page).getByRole('checkbox', { name: 'Show services that are switched off' }).check()
  await expect(page.locator('body')).not.toContainText(`Secret ${tag}`)
  await page.goto(`/prices/${theirs.id}/edit`)
  await expect(main(page).getByRole('heading', { level: 1, name: 'Service not found' })).toBeVisible()
  expect((await api(page, 'PATCH', `/services/${theirs.id}`, { rate_per_sqft: '1.00' })).status).toBe(404)
  expect((await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: theirs.id, area_sqft: '10' }] })).status).toBe(404)
  expect((await api(otherPage, 'GET', '/services')).json.find((s: { id: number }) => s.id === theirs.id).rate_per_sqft).toBe('99.00') // untouched
  await other.close()
})

test('technician pay: the owner sees it from the real server and it matches; staff never get it', async ({ page }) => {
  const name = `Pay ${unique()}`
  await signIn(page, 'B')
  const technician = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician')
  await made(api(page, 'PATCH', `/users/${technician.id}/pay`, { job_cut: '275.50' }), 200)
  const service = await made(api(page, 'POST', '/services', { name, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 6 }), 201)
  await page.goto('/quote')
  await quoteViaScreen(page, service.id, '1200')
  await expect(price(page)).toContainText('₹3,000.00')
  await main(page).getByRole('combobox', { name: 'Show technician pay (optional)' }).selectOption(String(technician.id))
  const server = (await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: service.id, area_sqft: '1200' }], technician_id: technician.id })).json
  expect(server.technician_cut).toBe('275.50')
  expect(server.owner_keeps).toBe('2724.50')
  await expect(price(page)).toContainText('Technician pay₹275.50')
  await expect(price(page)).toContainText('You keep₹2,724.50')

  await page.context().clearCookies()
  await signIn(page, 'S')
  await page.goto('/quote')
  await quoteViaScreen(page, service.id, '1200')
  await expect(price(page)).toContainText('₹3,000.00')
  await expect(main(page).getByRole('combobox', { name: /technician/i })).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/Technician pay|You keep|275\.50|2,724/)
  const asked = await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: service.id, area_sqft: '10' }], technician_id: technician.id })
  expect(asked.status).toBe(403)
  expect(JSON.stringify(asked.json)).not.toMatch(/275|cut/)
  expect((await api(page, 'GET', '/users')).status).toBe(403) // staff cannot even list the team
})

test('staff see the prices but cannot change them; a technician never sees prices at all', async ({ page }) => {
  const name = `Roles ${unique()}`
  await signIn(page, 'B')
  const service = await made(api(page, 'POST', '/services', { name, pest_type: 'other', rate_per_sqft: '5.00', warranty_months: 0 }), 201)

  await page.context().clearCookies()
  await signIn(page, 'S')
  await page.goto('/prices')
  await expect(rows(page).filter({ hasText: name })).toContainText('₹5.00 per sq ft')
  await expect(main(page).getByRole('link', { name: /add service/i })).toHaveCount(0)
  await expect(main(page).getByRole('link', { name: /^Edit/ })).toHaveCount(0)
  for (const path of ['/prices/new', `/prices/${service.id}/edit`]) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/$/)
  }
  expect((await api(page, 'POST', '/services', { name: 'x', pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0 })).status).toBe(403)
  expect((await api(page, 'PATCH', `/services/${service.id}`, { rate_per_sqft: '0.01' })).status).toBe(403)

  await page.context().clearCookies()
  await signIn(page, 'T')
  for (const path of ['/prices', '/quote', '/prices/new']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/today$/)
  }
  expect((await api(page, 'GET', '/services')).status).toBe(403)
  expect((await api(page, 'POST', '/quotes/calculate', { lines: [{ service_id: service.id, area_sqft: '10' }] })).status).toBe(403)
})

test('a hostile service name is saved and shown as plain text', async ({ page }) => {
  const evil = `<img src=x onerror="window.__pwned=1"> ${unique()}`
  await signIn(page, 'B')
  await made(api(page, 'POST', '/services', { name: evil, pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0 }), 201)
  await page.goto('/prices')
  await page.reload()
  await expect(rows(page).filter({ hasText: evil })).toHaveCount(1) // the whole name, with this run's tag
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await expect(main(page).locator('img')).toHaveCount(0)
  await page.goto('/quote')
  await expect(main(page).getByRole('combobox', { name: 'Service' }).getByRole('option', { name: new RegExp(evil.slice(-14)) })).toHaveCount(1)
})
