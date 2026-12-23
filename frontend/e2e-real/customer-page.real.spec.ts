import { expect, test, type Page } from '@playwright/test'

import { BASE, acct, addDays, api, completeAsTechnician, freshPhone, made, shortDate, signIn } from './support'

const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const main = (page: Page) => page.getByRole('main')

async function newCustomer(page: Page, tag: string, extra: Record<string, unknown> = {}) {
  return made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), area: 'Satellite', address: '12 Shyamal Society', notes: 'Prefers mornings', ...extra }), 201)
}

test('shows the real history: a warranty that started when the job was done, and visits in the right order', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const technician = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician')
  const service = await made(api(page, 'POST', '/services', { name: `Cockroach ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await newCustomer(page, tag)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const lines = [{ service_id: service.id, area_sqft: '400' }]
  const done = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, technician_id: technician.id, scheduled_date: today }), 201)
  await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, technician_id: technician.id, scheduled_date: addDays(today, 1) }), 201)
  await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines }), 201) // a quote: no technician, no date yet
  await completeAsTechnician(browser, done.id)

  await page.goto(`/customers/${customer.id}`)
  await expect(main(page).getByRole('heading', { level: 1, name: `Cust ${tag}` })).toBeVisible()

  const warranty = (await api(page, 'GET', `/warranties?customer_id=${customer.id}`)).json[0]
  const warranties = main(page).getByRole('region', { name: 'Warranties' }).getByRole('listitem')
  await expect(warranties).toHaveCount(1)
  await expect(warranties.first()).toContainText(`Cockroach ${tag}`)
  await expect(warranties.first()).toContainText(`Ends ${shortDate(warranty.warranty_ends_on)} · ${warranty.days_left} days left`)
  await expect(warranties.first()).toContainText('24 months warranty')

  const visits = main(page).getByRole('region', { name: 'Visits' }).getByRole('listitem')
  await expect(visits).toHaveCount(3)
  await expect(visits.nth(0)).toContainText('Not scheduled yet') // the quote, first
  await expect(visits.nth(0)).toContainText('Quote')
  await expect(visits.nth(1)).toContainText(shortDate(addDays(today, 1)))
  await expect(visits.nth(1)).toContainText('Scheduled')
  await expect(visits.nth(2)).toContainText(shortDate(today))
  await expect(visits.nth(2)).toContainText('Done')
  await expect(visits.nth(2)).toContainText('₹1,000.00')
})

test('editing sends only what changed, so a colleague\'s change made meanwhile is not overwritten', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  await page.goto(`/customers/${customer.id}/edit`)
  await expect(main(page).getByLabel('Area', { exact: true })).toHaveValue('Satellite')

  // While this form is open, a colleague changes the address (a second route to the same record).
  await made(api(page, 'PATCH', `/customers/${customer.id}`, { address: 'New address from a colleague' }), 200)

  await main(page).getByLabel('Area', { exact: true }).fill('Bopal')
  await main(page).getByLabel('Private notes').fill('')
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(new RegExp(`/customers/${customer.id}$`))
  await expect(main(page).getByText('Saved.')).toBeVisible()

  const now = (await api(page, 'GET', `/customers/${customer.id}`)).json
  expect(now.area).toBe('Bopal') // what this person changed
  expect(now.notes).toBeNull() // cleared
  expect(now.address).toBe('New address from a colleague') // the colleague's change survived
  expect(now.name).toBe(`Cust ${tag}`)
  expect(now.phone).toBe(customer.phone)
  await expect(main(page).getByText('New address from a colleague')).toBeVisible()
})

test('stopping WhatsApp skips a reminder that was waiting, and allowing it again turns messages back on', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const technician = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician')
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'termite', rate_per_sqft: '3.00', warranty_months: 12 }), 201)
  const customer = await newCustomer(page, tag)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: technician.id, scheduled_date: addDays(today, 1) }), 201)
  const reminderFor = async () => (await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json.find((r: { job_id: number; kind: string }) => r.job_id === job.id && r.kind === 'job_confirmation')
  expect((await reminderFor()).status).toBe('pending') // tomorrow's visit: a confirmation is waiting to be sent

  await page.goto(`/customers/${customer.id}`)
  await main(page).getByRole('button', { name: 'Stop WhatsApp messages' }).click()
  await expect(main(page).getByRole('status').filter({ hasText: 'Anything waiting for them was skipped' })).toBeVisible() // (other parts of the page show their own "Loading…" status while they load)
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json.whatsapp_opt_out).toBe(true)
  expect((await reminderFor()).status).toBe('skipped') // the server skipped it

  await page.reload()
  await expect(main(page).getByRole('button', { name: 'Allow WhatsApp messages again' })).toBeVisible() // the state is real, not just on screen
  await main(page).getByRole('button', { name: 'Allow WhatsApp messages again' }).click()
  await expect(main(page).getByRole('status')).toContainText('on again')
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json.whatsapp_opt_out).toBe(false)
})

test('another business\'s customer: "not found" on the page and the edit page, never their details', async ({ page, browser }) => {
  const tag = unique()
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  const key = test.info().project.name === 'phone' ? 'C_PHONE' : 'C_DESKTOP'
  await otherPage.goto(`${BASE}/login`)
  await otherPage.getByLabel('Phone number').fill(acct(key).phone)
  await otherPage.getByLabel('Password', { exact: true }).fill(acct(key).password)
  await otherPage.getByRole('button', { name: 'Sign in' }).click()
  await otherPage.waitForURL((url) => url.pathname !== '/login')
  const theirs = await newCustomer(otherPage, `Secret ${tag}`)

  await signIn(page, 'B')
  for (const path of [`/customers/${theirs.id}`, `/customers/${theirs.id}/edit`]) {
    await page.goto(path)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customer not found' })).toBeVisible()
    await expect(page.locator('body')).not.toContainText(`Secret ${tag}`)
  }
  expect((await api(page, 'GET', `/warranties?customer_id=${theirs.id}`)).json).toEqual([]) // no history of theirs either
  expect((await api(page, 'GET', `/jobs?customer_id=${theirs.id}`)).json).toEqual([])
  await other.close()
})

test('changing a phone number to one that is already in use warns, naming the other customer', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const first = await newCustomer(page, `One ${tag}`)
  const second = await newCustomer(page, `Two ${tag}`)
  await page.goto(`/customers/${second.id}/edit`)
  await main(page).getByLabel('Phone number').fill(first.phone)
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(main(page).getByRole('alert')).toContainText(`There is already a customer with this phone number: Cust One ${tag}`)
  expect((await api(page, 'GET', `/customers/${second.id}`)).json.phone).toBe(second.phone) // nothing was saved yet
  await main(page).getByRole('button', { name: 'Save anyway' }).click()
  await expect(page).toHaveURL(new RegExp(`/customers/${second.id}$`))
  expect((await api(page, 'GET', `/customers/${second.id}`)).json.phone).toBe(first.phone)
})

test('an erased customer is shown as erased, cannot be edited, and keeps their jobs', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'rodent', rate_per_sqft: '1.00', warranty_months: 6 }), 201)
  const customer = await newCustomer(page, tag)
  await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }] }), 201)
  await made(api(page, 'POST', `/customers/${customer.id}/erase`, { confirm: 'ERASE' }), 200)

  await page.goto(`/customers/${customer.id}`)
  await expect(main(page).getByRole('heading', { level: 1, name: `Erased customer #${customer.id}` })).toBeVisible()
  await expect(main(page).getByRole('note')).toContainText('erased at their request')
  await expect(main(page).getByRole('link', { name: 'Edit' })).toHaveCount(0)
  await expect(main(page).getByRole('button', { name: /WhatsApp/ })).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(tag) // the name, area and notes are really gone from the screen
  await expect(main(page).getByRole('region', { name: 'Visits' }).getByRole('listitem')).toHaveCount(1) // the job was kept
  await page.goto(`/customers/${customer.id}/edit`)
  await expect(main(page).getByRole('note')).toContainText('It cannot be edited')
  expect((await api(page, 'PATCH', `/customers/${customer.id}`, { area: 'x' })).status).toBe(409) // and the server agrees
})

test('hostile text is saved and shown as plain text on the customer page, even after a reload', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag, { notes: '<script>window.__pwned=2</script>\nsecond line', address: '<img src=x onerror="window.__pwned=1">' })
  await page.goto(`/customers/${customer.id}`)
  await page.reload()
  await expect(main(page)).toContainText('<script>window.__pwned=2</script>')
  await expect(main(page)).toContainText('<img src=x onerror="window.__pwned=1">')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await expect(main(page).locator('img')).toHaveCount(0)
  // The line break in the notes is kept.
  expect(await main(page).getByText('second line').evaluate((el) => (el.textContent ?? '').includes('\n'))).toBe(true)
})

test('the server, not only the form, refuses bad edits', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  const patch = (body: unknown) => api(page, 'PATCH', `/customers/${customer.id}`, body)
  expect((await patch({ name: 'Bad\u0000Name' })).status).toBe(422)
  expect((await patch({ name: '' })).status).toBe(422)
  expect((await patch({ name: 'x'.repeat(101) })).status).toBe(422)
  expect((await patch({ phone: 'abc' })).status).toBe(422)
  expect((await patch({})).status).toBe(422) // nothing to update
  expect((await patch({ phone: null })).status).toBe(422) // a phone cannot be cleared
  expect((await api(page, 'PATCH', '/customers/0', { area: 'x' })).status).toBe(422) // an impossible id, refused before the database
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json.name).toBe(`Cust ${tag}`) // nothing changed
})

test('staff can open and edit a customer; a technician is steered away and refused by the server', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const customer = await newCustomer(page, tag)
  await page.context().clearCookies()

  await signIn(page, 'S')
  await page.goto(`/customers/${customer.id}/edit`)
  await main(page).getByLabel('Area', { exact: true }).fill('Thaltej')
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(new RegExp(`/customers/${customer.id}$`))
  await expect(main(page).getByText('Thaltej', { exact: true })).toBeVisible()

  await page.context().clearCookies()
  await signIn(page, 'T')
  for (const path of [`/customers/${customer.id}`, `/customers/${customer.id}/edit`]) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/today$/)
  }
  for (const [method, path, body] of [['GET', `/customers/${customer.id}`], ['PATCH', `/customers/${customer.id}`, { area: 'x' }], ['GET', `/warranties?customer_id=${customer.id}`], ['GET', `/jobs?customer_id=${customer.id}`]] as const) {
    expect((await api(page, method, path, body)).status, `${method} ${path}`).toBe(403)
  }
})
