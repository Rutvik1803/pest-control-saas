import { expect, test, type Page } from '@playwright/test'

import { acct, addDays, api, freshPhone, made, shortDate, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const saveButton = (page: Page) => main(page).getByRole('button', { name: /save as quote|schedule job/i })

async function setup(page: Page, tag: string, rate = '2.50') {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: rate, warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), area: 'Satellite' }), 201)
  const technician = (await api(page, 'GET', '/technicians')).json[0]
  const today: string = (await api(page, 'GET', '/overview')).json.today
  return { service, customer, technician, today }
}
async function pickCustomer(page: Page, tag: string) {
  await main(page).getByLabel('Find the customer').fill(`Cust ${tag}`)
  await main(page).getByRole('button', { name: new RegExp(`Cust ${tag}`) }).click()
  await expect(main(page).getByRole('button', { name: 'Change customer' })).toBeVisible()
}
async function pickWork(page: Page, serviceId: number, sqft: string) {
  await main(page).getByRole('combobox', { name: 'Service' }).selectOption(String(serviceId))
  await main(page).getByLabel('Area (square feet)').fill(sqft)
  await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('Total to tell the customer')
}
const jobIdFromUrl = (page: Page) => Number(new URL(page.url()).pathname.split('/').pop())

test('a quote made through the screen: saved as a quote, the price copied from the price list', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service } = await setup(page, tag)
  await page.goto('/jobs/new')
  await pickCustomer(page, tag)
  await pickWork(page, service.id, '400')
  await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('₹1,000.00') // 400 sq ft at 2.50
  await saveButton(page).click()
  await expect(page).toHaveURL(/\/jobs\/\d+$/)
  await expect(main(page).getByRole('status').filter({ hasText: 'Quote saved' })).toBeVisible()
  const job = (await api(page, 'GET', `/jobs/${jobIdFromUrl(page)}`)).json
  expect(job.status).toBe('quoted')
  expect(job.technician).toBeNull()
  expect(job.scheduled_date).toBeNull()
  expect(job.total_amount).toBe('1000.00')
  expect(job.items[0].rate_per_sqft).toBe('2.50')
  expect(job.items[0].service_name).toBe(`Svc ${tag}`)
})

test('a scheduled job: the technician\'s pay is copied into it, and the day-before reminder is really created', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, customer, technician, today } = await setup(page, tag)
  await made(api(page, 'PATCH', `/users/${(await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician').id}/pay`, { job_cut: '210.00' }), 200)
  const tomorrow = addDays(today, 1)

  await page.goto('/jobs/new')
  await pickCustomer(page, tag)
  await pickWork(page, service.id, '400')
  await main(page).getByRole('combobox', { name: 'Technician' }).selectOption(String(technician.id))
  await expect(main(page).getByRole('status').filter({ hasText: 'Choose both a technician and a date' })).toBeVisible()
  await main(page).getByRole('button', { name: 'Tomorrow' }).click()
  await main(page).getByLabel('Notes for the technician (optional)').fill('Ring the bell twice')
  await main(page).getByRole('button', { name: 'Schedule job' }).click()
  await expect(page).toHaveURL(/\/jobs\/\d+$/)
  await expect(main(page).getByRole('status').filter({ hasText: 'Job scheduled.' })).toBeVisible()
  await expect(main(page).getByText('Technician pay for this job')).toBeVisible()
  await expect(main(page)).toContainText('₹210.00')

  const id = jobIdFromUrl(page)
  const job = (await api(page, 'GET', `/jobs/${id}`)).json
  expect(job.status).toBe('scheduled')
  expect(job.scheduled_date).toBe(tomorrow)
  expect(job.technician.id).toBe(technician.id)
  expect(job.technician_cut).toBe('210.00') // copied at this moment
  expect(job.notes).toBe('Ring the bell twice')
  // The server prepared tomorrow's confirmation reminder for this job.
  const reminder = (await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json.find((r: { job_id: number; kind: string }) => r.job_id === id && r.kind === 'job_confirmation')
  expect(reminder, 'a confirmation reminder was created').toBeDefined()
  expect(reminder.status).toBe('pending')
  // And the customer's page lists the visit.
  await page.goto(`/customers/${customer.id}`)
  await expect(main(page).getByRole('region', { name: 'Visits' }).getByRole('listitem').filter({ hasText: shortDate(tomorrow) })).toContainText('Scheduled')

  // A later change of the technician's pay does not rewrite this job.
  await made(api(page, 'PATCH', `/users/${technician.id}/pay`, { job_cut: '999.00' }), 200)
  expect((await api(page, 'GET', `/jobs/${id}`)).json.technician_cut).toBe('210.00')
})

test('opened from the calculator or a customer\'s page, the form arrives filled in', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, customer } = await setup(page, tag)
  await page.goto('/quote')
  await main(page).getByRole('combobox', { name: 'Service' }).selectOption(String(service.id))
  await main(page).getByLabel('Area (square feet)').fill('800')
  await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('₹2,000.00')
  await main(page).getByRole('link', { name: 'Make a job from this quote' }).click()
  await expect(main(page).getByRole('combobox', { name: 'Service' })).toHaveValue(String(service.id))
  await expect(main(page).getByLabel('Area (square feet)')).toHaveValue('800')
  await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('Total to tell the customer₹2,000.00')
  await pickCustomer(page, tag)
  await saveButton(page).click()
  await expect(page).toHaveURL(/\/jobs\/\d+$/)
  expect((await api(page, 'GET', `/jobs/${jobIdFromUrl(page)}`)).json.total_amount).toBe('2000.00') // the same price as the calculator showed

  await page.goto(`/customers/${customer.id}`)
  await main(page).getByRole('link', { name: 'New job' }).click()
  await expect(main(page).getByText(`Cust ${tag}`)).toBeVisible()
  await expect(main(page).getByRole('button', { name: 'Change customer' })).toBeVisible()
})

test('the date limits are the server\'s: the screen uses the business\'s own today, and the server refuses the rest', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, customer, technician, today } = await setup(page, tag)
  await page.goto('/jobs/new')
  const dateBox = main(page).getByLabel('Date of the visit')
  await expect(dateBox).toHaveAttribute('min', today) // the business's today from the server, not the phone's clock
  await expect(dateBox).toHaveAttribute('max', addDays(today, 366)!)

  const make = (day: string) => api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '10' }], technician_id: technician.id, scheduled_date: day })
  expect((await make(today)).status).toBe(201)
  expect((await make(addDays(today, 366)!)).status).toBe(201)
  expect((await make(addDays(today, 367)!)).status).toBe(422)
  expect((await make(addDays(today, -1)!)).status).toBe(422)
})

test('the server refuses bad jobs itself, with no crash, and a job needs both a technician and a date to be scheduled', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, customer, technician, today } = await setup(page, tag)
  const lines = [{ service_id: service.id, area_sqft: '100' }]
  const post = (over: Record<string, unknown>) => api(page, 'POST', '/jobs', { customer_id: customer.id, lines, ...over })
  expect((await post({ lines: [] })).status).toBe(422)
  expect((await post({ lines: Array.from({ length: 21 }, () => lines[0]) })).status).toBe(422)
  expect((await post({ lines: [{ service_id: service.id, area_sqft: '0' }] })).status).toBe(422)
  expect((await post({ lines: [{ service_id: 999999999, area_sqft: '10' }] })).status).toBe(404)
  expect((await post({ customer_id: 999999999 })).status).toBe(404)
  expect((await post({ technician_id: 999999999 })).status).toBe(404)
  expect((await post({ notes: 'x'.repeat(2001) })).status).toBe(422)
  expect((await post({ notes: 'bad\u0000text' })).status).toBe(422)
  expect((await post({ scheduled_date: 'tomorrow' })).status).toBe(422)
  // The owner's own id is not a technician.
  const ownerId = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'owner').id
  expect((await post({ technician_id: ownerId })).status).toBe(404)
  // Only a technician, or only a date: still a quote.
  expect((await made(post({ technician_id: technician.id }), 201)).status).toBe('quoted')
  expect((await made(post({ scheduled_date: today }), 201)).status).toBe('quoted')
  expect((await made(post({ technician_id: technician.id, scheduled_date: today }), 201)).status).toBe('scheduled')
})

test('an erased customer cannot be given a job, and is never offered in the picker', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, customer } = await setup(page, tag)
  await made(api(page, 'POST', `/customers/${customer.id}/erase`, { confirm: 'ERASE' }), 200)
  const refused = await api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '10' }] })
  expect(refused.status).toBe(409)
  await page.goto('/jobs/new')
  await main(page).getByLabel('Find the customer').fill(`Erased customer #${customer.id}`)
  await expect(main(page).getByText(/No customer matches/)).toBeVisible()
  await page.goto(`/jobs/new?customer=${customer.id}`)
  await expect(main(page).getByLabel('Find the customer')).toBeVisible() // not pre-chosen
})

test("another business's customer, technician and job are invisible and untouchable", async ({ page, browser }) => {
  const tag = unique()
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  const key = test.info().project.name === 'phone' ? 'C_PHONE' : 'C_DESKTOP'
  await otherPage.goto('http://localhost:5173/login')
  await otherPage.getByLabel('Phone number').fill(acct(key).phone)
  await otherPage.getByLabel('Password', { exact: true }).fill(acct(key).password)
  await otherPage.getByRole('button', { name: 'Sign in' }).click()
  await otherPage.waitForURL((url) => url.pathname !== '/login')
  const theirService = await made(api(otherPage, 'POST', '/services', { name: `Theirs ${tag}`, pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0 }), 201)
  const theirCustomer = await made(api(otherPage, 'POST', '/customers', { name: `Secret ${tag}`, phone: freshPhone() }), 201)
  const theirJob = await made(api(otherPage, 'POST', '/jobs', { customer_id: theirCustomer.id, lines: [{ service_id: theirService.id, area_sqft: '5' }] }), 201)

  await signIn(page, 'B')
  const { service, customer } = await setup(page, tag)
  // Their customer: not found in the picker, not pre-chosen from the address, and the server says 404.
  await page.goto('/jobs/new')
  await main(page).getByLabel('Find the customer').fill(`Secret ${tag}`)
  await expect(main(page).getByText(/No customer matches/)).toBeVisible()
  await page.goto(`/jobs/new?customer=${theirCustomer.id}`)
  await expect(main(page).getByLabel('Find the customer')).toBeVisible()
  expect((await api(page, 'POST', '/jobs', { customer_id: theirCustomer.id, lines: [{ service_id: service.id, area_sqft: '10' }] })).status).toBe(404)
  // Their service in my job, my customer with their job's id: all 404.
  expect((await api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: theirService.id, area_sqft: '10' }] })).status).toBe(404)
  // Their job: not found on the page, and by the API.
  await page.goto(`/jobs/${theirJob.id}`)
  await expect(main(page).getByRole('heading', { level: 1, name: 'Job not found' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(`Secret ${tag}`)
  expect((await api(page, 'GET', `/jobs/${theirJob.id}`)).status).toBe(404)
  await other.close()
})

test('staff can make jobs (choosing from the names-only technician list) and never see the technician\'s pay on them', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, today } = await setup(page, tag)
  await made(api(page, 'PATCH', `/users/${(await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician').id}/pay`, { job_cut: '333.00' }), 200)
  await page.context().clearCookies()
  await signIn(page, 'S')
  await page.goto('/jobs/new')
  await pickCustomer(page, tag)
  await pickWork(page, service.id, '100')
  const technicianSelect = main(page).getByRole('combobox', { name: 'Technician' })
  const options = await technicianSelect.getByRole('option').allTextContents()
  expect(options.length).toBeGreaterThanOrEqual(2) // "No technician yet" and at least one name
  await technicianSelect.selectOption({ index: 1 })
  await main(page).getByRole('button', { name: 'Today' }).click()
  await main(page).getByRole('button', { name: 'Schedule job' }).click()
  await expect(page).toHaveURL(/\/jobs\/\d+$/)
  await expect(main(page).getByText('Technician pay for this job')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('333.00')
  const job = (await api(page, 'GET', `/jobs/${jobIdFromUrl(page)}`)).json
  expect(job.technician_cut).toBeNull() // the server does not send staff the pay
  expect(job.scheduled_date).toBe(today)
})

test('a technician cannot reach any of it, and the server refuses', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service, customer } = await setup(page, tag)
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '10' }] }), 201)
  await page.context().clearCookies()
  await signIn(page, 'T')
  for (const path of ['/jobs', '/jobs/new', `/jobs/${job.id}`]) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/today$/)
  }
  expect((await api(page, 'GET', `/jobs/${job.id}`)).status).toBe(403)
  expect((await api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '10' }] })).status).toBe(403)
  expect((await api(page, 'GET', '/technicians')).status).toBe(403)
})

test('hostile notes are saved and shown as plain text, even after a reload', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { service } = await setup(page, tag)
  await page.goto('/jobs/new')
  await pickCustomer(page, tag)
  await pickWork(page, service.id, '50')
  await main(page).getByLabel('Notes for the technician (optional)').fill('<img src=x onerror="window.__pwned=1"> line one\nline two')
  await saveButton(page).click()
  await expect(page).toHaveURL(/\/jobs\/\d+$/)
  await page.reload()
  await expect(main(page)).toContainText('<img src=x onerror="window.__pwned=1"> line one')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await expect(main(page).locator('img')).toHaveCount(0)
})
