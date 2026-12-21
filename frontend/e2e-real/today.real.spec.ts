import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, addDays, api, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const cards = (page: Page) => main(page).getByRole('article')

/** The technician T on their own phone (a separate browser profile). */
async function technicianPage(browser: Browser) {
  const context = await browser.newContext(test.info().project.use)
  const page = await context.newPage()
  await signIn(page, 'T')
  return { page, context }
}

async function setup(page: Page, tag: string) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), address: `7 ${tag} Road`, area: 'Bopal' }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)! // the technician who will open the page
  const other = await made(api(page, 'POST', '/users', { name: `Other ${tag}`, phone: freshPhone(), password: `Pw-${tag}-correct-horse-9`, role: 'technician', job_cut: '200.00' }), 201)
  await made(api(page, 'PATCH', `/users/${me.id}/pay`, { job_cut: '150.00' }), 200)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const lines = [{ service_id: service.id, area_sqft: '400' }]
  const job = (over: Record<string, unknown>) => made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, ...over }), 201)
  return { customer, me, other, today, job }
}

test('a technician sees exactly their own visits for today, with what is needed at the door, and no money', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { customer, me, other, today, job } = await setup(page, tag)
  const mine = await job({ technician_id: me.id, scheduled_date: today, notes: `Gate code ${tag}` })
  await job({ technician_id: me.id, scheduled_date: addDays(today, 1) }) // tomorrow: not on today's page
  await job({ technician_id: other.id, scheduled_date: today }) // someone else's
  await job({}) // a quote, nobody's

  const t = await technicianPage(browser)
  await expect(t.page).toHaveURL(/\/today$/)
  await expect(main(t.page).getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  const mineToday = (await api(t.page, 'GET', '/my/jobs')).json as { id: number }[]
  await expect(cards(t.page)).toHaveCount(mineToday.length)
  const card = cards(t.page).filter({ hasText: `Cust ${tag}` })
  await expect(card).toHaveCount(1) // only the one that is theirs and today's
  await expect(card).toContainText(`7 ${tag} Road, Bopal`)
  await expect(card).toContainText(`Svc ${tag} · 400 sq ft`)
  await expect(card).toContainText(`Gate code ${tag}`)
  await expect(card.getByRole('link', { name: new RegExp(`^Call Cust ${tag}`) })).toHaveAttribute('href', `tel:${customer.phone}`)
  await expect(card).toContainText('To do')
  await expect(main(t.page).getByText(/^[A-Z][a-z]+, \d{1,2} [A-Z][a-z]+ \d{4}$/)).toBeVisible() // the day's date, taken from the visits (the server's "today")
  expect(((await api(t.page, 'GET', '/my/jobs')).json as { scheduled_date: string }[]).every((j) => j.scheduled_date === today)).toBe(true)

  // No price and no pay: not on the screen, and not in what the server sent.
  await expect(t.page.locator('body')).not.toContainText(/₹|150\.00|1,000|1000\.00/)
  const raw = JSON.stringify((await api(t.page, 'GET', '/my/jobs')).json)
  expect(raw).not.toMatch(/total_amount|technician_cut|rate_per_sqft|amount|job_cut|price/i)
  expect(mineToday.map((j) => j.id)).toContain(mine.id)
  await t.context.close()
})

test('finishing a visit moves it to the bottom as Done, with the technician\'s note', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { me, today, job } = await setup(page, tag)
  const first = await job({ technician_id: me.id, scheduled_date: today })
  await job({ technician_id: me.id, scheduled_date: today })

  const t = await technicianPage(browser)
  await made(api(t.page, 'POST', `/my/jobs/${first.id}/complete`, { notes: `Treated ${tag}` }), 200)
  await t.page.goto('/today')
  const done = cards(t.page).filter({ hasText: 'Done' })
  await expect(done.filter({ hasText: `Treated ${tag}` })).toHaveCount(1)
  // Visits still to do come before finished ones.
  const order = await cards(t.page).evaluateAll((els) => els.map((el) => /Done/.test(el.textContent ?? '')))
  expect(order).toEqual([...order].sort((a, b) => Number(a) - Number(b)))
  await expect(main(t.page).getByText(/\d+ visits? to do, \d+ done\./)).toBeVisible()
  await t.context.close()
})

test('a technician cannot see another technician\'s or another business\'s visit, by the screen or the server', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { other, today, job } = await setup(page, tag)
  const theirs = await job({ technician_id: other.id, scheduled_date: today })

  const t = await technicianPage(browser)
  await expect(t.page.locator('body')).not.toContainText(`Cust ${tag}`)
  expect((await api(t.page, 'GET', `/my/jobs/${theirs.id}`)).status).toBe(404) // looks exactly like a job that does not exist
  expect((await api(t.page, 'POST', `/my/jobs/${theirs.id}/complete`, {})).status).toBe(404)
  expect((await api(t.page, 'GET', `/my/jobs?day=${today}`)).json.some((j: { id: number }) => j.id === theirs.id)).toBe(false)
  // The office's calls are refused outright.
  for (const [method, path] of [['GET', '/jobs'], ['GET', `/jobs/${theirs.id}`], ['GET', '/customers'], ['GET', '/overview'], ['GET', '/technicians']] as const) {
    expect((await api(t.page, method, path)).status, `${method} ${path}`).toBe(403)
  }
  await t.context.close()
})

test('the office is steered away from the technician page, and the server refuses its calls to /my/jobs', async ({ page }) => {
  await signIn(page, 'B')
  await page.goto('/today')
  await expect(page).not.toHaveURL(/\/today$/)
  expect((await api(page, 'GET', '/my/jobs')).status).toBe(403)
})

test('a technician with nothing today sees a plain sentence', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { other } = await setup(page, tag)
  void other
  const context = await browser.newContext(test.info().project.use)
  const t = await context.newPage()
  // A brand new technician has nothing assigned.
  const fresh = { phone: freshPhone(), password: `Pw-${tag}-correct-horse-9` }
  await made(api(page, 'POST', '/users', { name: `Fresh ${tag}`, phone: fresh.phone, password: fresh.password, role: 'technician', job_cut: '100.00' }), 201)
  await t.goto('/login')
  await t.getByLabel('Phone number').fill(fresh.phone)
  await t.getByLabel('Password', { exact: true }).fill(fresh.password)
  await t.getByRole('button', { name: 'Sign in' }).click()
  await t.waitForURL((url) => url.pathname === '/today')
  await expect(main(t).getByText('No visits for you today.')).toBeVisible()
  await context.close()
})
