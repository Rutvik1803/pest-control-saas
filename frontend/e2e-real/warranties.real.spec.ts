import { expect, test, type Page } from '@playwright/test'

import { acct, api, completeAsTechnician, freshPhone, made, shortDate, signIn } from './support'

const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const main = (page: Page) => page.getByRole('main')
const cards = (page: Page) => main(page).getByRole('listitem')
const search = (page: Page) => main(page).getByRole('searchbox', { name: 'Search warranties' })
const chip = (page: Page, name: string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name, exact: true })
const LABEL = { active: 'Running', expiring: 'Ending soon', expired: 'Ended' } as const

type Hit = { customer: { id: number; name: string }; job_id: number; service_name: string; warranty_months: number; warranty_ends_on: string; days_left: number; status: keyof typeof LABEL }

/** A customer with a finished job of two services (so two warranties), done by the real technician. */
async function house(page: Page, browser: import('@playwright/test').Browser, tag: string) {
  const technician = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician')
  const cockroach = await made(api(page, 'POST', '/services', { name: `Cockroach ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const termite = await made(api(page, 'POST', '/services', { name: `Termite ${tag}`, pest_type: 'termite', rate_per_sqft: '4.00', warranty_months: 60 }), 201)
  const phone = freshPhone()
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone, area: `Area${tag}`, address: `7 Lane ${tag}` }), 201)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: cockroach.id, area_sqft: '400' }, { service_id: termite.id, area_sqft: '250.5' }], technician_id: technician.id, scheduled_date: today }), 201)
  await completeAsTechnician(browser, job.id)
  // Give the job its pay, so this test does not leave a finished job "with no pay set" in the shared business (the payouts tests count those).
  await made(api(page, 'PATCH', `/payouts/jobs/${job.id}`, { technician_cut: '100.00' }), 200)
  return { customer, phone, job }
}

test('finds the house by name, area, address or the last 4 digits of the phone, and every card agrees with the server', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { customer, phone, job } = await house(page, browser, tag)
  const hits: Hit[] = (await api(page, 'GET', `/warranties?q=${encodeURIComponent(`Cust ${tag}`)}`)).json
  expect(hits).toHaveLength(2)

  await page.goto('/more/warranties')
  for (const term of [`Cust ${tag}`, `Area${tag}`.toLowerCase(), `Lane ${tag}`, phone.slice(-4) + ' ']) {
    await search(page).fill(term)
    // Other tests' customers may share a phone ending, so look for ours inside what is shown.
    await expect(cards(page).filter({ hasText: `Cust ${tag}` })).toHaveCount(2)
  }
  await search(page).fill(`Cust ${tag}`)
  await expect(cards(page)).toHaveCount(2)
  for (const hit of hits) {
    const card = cards(page).filter({ hasText: hit.service_name })
    await expect(card).toContainText(LABEL[hit.status])
    await expect(card).toContainText(`Ends ${shortDate(hit.warranty_ends_on)} · ${hit.days_left} days left`)
    await expect(card).toContainText(`${hit.warranty_months} months warranty`)
    await expect(card.getByRole('link', { name: `Cust ${tag}`, exact: true })).toHaveAttribute('href', `/customers/${customer.id}`)
    await expect(card.getByRole('link', { name: /^Open the job/ })).toHaveAttribute('href', `/jobs/${hit.job_id}`)
  }
  await expect(cards(page).filter({ hasText: 'Termite' })).toContainText('250.50 sq ft')
  await expect(cards(page).filter({ hasText: 'Cockroach' })).toContainText('400 sq ft')
  expect(hits.every((h) => h.job_id === job.id)).toBe(true)
  // The 60-month warranty is listed before the 24-month one: furthest end date first, as the server orders them.
  await expect(cards(page).first()).toContainText('Termite')
})

test('each view shows exactly what the server says for it; Home\'s "ending soon" count and this page agree', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await house(page, browser, tag)
  await page.goto('/more/warranties')
  await search(page).fill(`Cust ${tag}`)
  for (const [view, status] of [['All', 'all'], ['Running', 'covered'], ['Ending soon', 'expiring'], ['Ended', 'expired']] as const) {
    await chip(page, view).click()
    const hits: Hit[] = (await api(page, 'GET', `/warranties?q=${encodeURIComponent(`Cust ${tag}`)}&status=${status}`)).json
    if (hits.length === 0) await expect(main(page)).toContainText('warranties found for')
    else await expect(cards(page)).toHaveCount(hits.length)
  }
  // Home counts warranties ending soon; the page it leads to lists exactly those.
  const expiring: Hit[] = (await api(page, 'GET', '/warranties?status=expiring&limit=100')).json
  const overview = (await api(page, 'GET', '/overview')).json
  expect(overview.warranties_expiring).toBe(expiring.length)
  await page.goto('/')
  const line = main(page).getByRole('link', { name: /warranties? ending soon/ })
  if (expiring.length === 0) {
    await expect(line).toHaveCount(0)
  } else {
    await line.click()
    await expect(page).toHaveURL(/\/more\/warranties\?view=ending$/)
    await expect(cards(page)).toHaveCount(Math.min(expiring.length, 50))
    for (const card of await cards(page).all()) await expect(card).toContainText('Ending soon')
  }
})

test('odd text is searched as plain text: "%" and "_" match nothing, quotes do no harm, a control character is refused in words', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await house(page, browser, tag)
  await page.goto('/more/warranties')
  await expect(cards(page).first()).toBeVisible()
  for (const odd of ['%', '_', '\\', "' OR 1=1 --", '"; DROP TABLE customers; --', '<script>window.__pwned=1</script>', '%%%%', '_____']) {
    await search(page).fill(odd)
    await expect(main(page)).toContainText('warranties found for')
    expect(await cards(page).count()).toBe(0)
  }
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  // What the screen does not stop, the server does: a control character is a plain 422, not a crash.
  const refused = await api(page, 'GET', `/warranties?q=${encodeURIComponent('a\u0000b')}`)
  expect(refused.status).toBe(422)
  expect(JSON.stringify(refused.json)).not.toMatch(/Traceback|psycopg|sqlalchemy/i)
  // Still working afterwards.
  await search(page).fill(`Cust ${tag}`)
  await expect(cards(page)).toHaveCount(2)
})

test('another business sees none of it; staff see the same as the owner; a technician is refused', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await house(page, browser, tag)
  const ours: Hit[] = (await api(page, 'GET', `/warranties?q=${encodeURIComponent(`Cust ${tag}`)}`)).json
  expect(ours).toHaveLength(2)

  // Staff, in their own browser profile.
  const staff = await (await browser.newContext()).newPage()
  await staff.goto('http://localhost:' + (process.env['E2E_PORT'] ?? 5173) + '/login')
  await staff.getByLabel('Phone number').fill(acct('S').phone)
  await staff.getByLabel('Password', { exact: true }).fill(acct('S').password)
  const answered = staff.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await staff.getByRole('button', { name: 'Sign in' }).click()
  await answered
  await staff.waitForURL((url) => url.pathname !== '/login')
  await staff.goto('/more/warranties')
  await search(staff).fill(`Cust ${tag}`)
  await expect(cards(staff)).toHaveCount(2)
  await staff.context().close()

  // A technician is steered away, and the server refuses the call.
  const tech = await (await browser.newContext()).newPage()
  await tech.goto('http://localhost:' + (process.env['E2E_PORT'] ?? 5173) + '/login')
  await tech.getByLabel('Phone number').fill(acct('T').phone)
  await tech.getByLabel('Password', { exact: true }).fill(acct('T').password)
  const techAnswered = tech.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await tech.getByRole('button', { name: 'Sign in' }).click()
  await techAnswered
  await tech.waitForURL((url) => url.pathname !== '/login')
  await tech.goto('/more/warranties')
  await expect(tech).toHaveURL(/\/today$/)
  expect((await api(tech, 'GET', '/warranties')).status).toBe(403)
  await tech.context().close()

  // Another business: nothing, on the screen and from the server.
  const who = test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP'
  const outsider = await (await browser.newContext()).newPage()
  await outsider.goto('http://localhost:' + (process.env['E2E_PORT'] ?? 5173) + '/login')
  await outsider.getByLabel('Phone number').fill(acct(who).phone)
  await outsider.getByLabel('Password', { exact: true }).fill(acct(who).password)
  const outsiderAnswered = outsider.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await outsider.getByRole('button', { name: 'Sign in' }).click()
  await outsiderAnswered
  await outsider.waitForURL((url) => url.pathname !== '/login')
  expect((await api(outsider, 'GET', `/warranties?q=${encodeURIComponent(`Cust ${tag}`)}`)).json).toEqual([])
  await outsider.goto('/more/warranties')
  await search(outsider).fill(`Cust ${tag}`)
  await expect(main(outsider)).toContainText('warranties found for')
  await outsider.context().close()
})

test('an erased customer is no longer found by their old name, and shows as erased without a phone', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { customer } = await house(page, browser, tag)
  await made(api(page, 'POST', `/customers/${customer.id}/erase`, { confirm: 'ERASE' }), 200)
  await page.goto('/more/warranties')
  await search(page).fill(`Cust ${tag}`)
  await expect(main(page)).toContainText('warranties found for') // the old name is gone
  await search(page).fill(`Erased customer #${customer.id}`)
  await expect(cards(page)).toHaveCount(2) // the warranties are kept (the business must keep its records)
  await expect(cards(page).first()).toContainText(`Erased customer #${customer.id}`)
  await expect(cards(page).first().getByRole('link', { name: /^Call/ })).toHaveCount(0)
  await expect(main(page)).not.toContainText(`Area${tag}`)
})
