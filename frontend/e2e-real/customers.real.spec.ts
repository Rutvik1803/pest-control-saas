import { expect, test, type Page } from '@playwright/test'

import { api, freshPhone, made, signIn } from './support'

const rows = (page: Page) => page.getByRole('main').getByRole('list').getByRole('listitem')
const searchBox = (page: Page) => page.getByRole('searchbox', { name: 'Search customers' })
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`

async function addViaForm(page: Page, fields: { name: string; phone: string; area?: string; address?: string }) {
  await page.goto('/customers/new')
  await page.getByLabel('Name', { exact: true }).fill(fields.name)
  await page.getByLabel('Phone number').fill(fields.phone)
  if (fields.area) await page.getByLabel('Area').fill(fields.area)
  if (fields.address) await page.getByLabel('Address').fill(fields.address)
  await page.getByRole('button', { name: 'Save customer' }).click()
}

test('adds a real customer through the form, then finds them by name, area and the last digits of the phone', async ({ page }) => {
  const tag = unique()
  const phone = freshPhone()
  await signIn(page, 'B')
  await addViaForm(page, { name: `Mehul ${tag}`, phone: `${phone.slice(0, 5)} ${phone.slice(5)}`, area: `Satellite${tag}`, address: '12 Shyamal Society' })
  await expect(page).toHaveURL(/\/customers$/)
  await expect(page.getByRole('status').filter({ hasText: `Added Mehul ${tag}.` })).toBeVisible()

  // The phone was stored cleaned (spaces removed), and the call link uses it.
  await searchBox(page).fill(tag)
  await expect(rows(page)).toHaveCount(1)
  await expect(page.getByRole('link', { name: `Call Mehul ${tag} on ${phone}` })).toHaveAttribute('href', `tel:${phone}`)
  await expect(rows(page).first()).toContainText(`Satellite${tag} · 12 Shyamal Society`)

  await searchBox(page).fill(`satellite${tag.toUpperCase()}`) // not case sensitive
  await expect(rows(page)).toHaveCount(1)
  await searchBox(page).fill(phone.slice(-4))
  await expect(rows(page).filter({ hasText: `Mehul ${tag}` })).toHaveCount(1)
})

test('warns about the same phone number twice, for real', async ({ page }) => {
  const tag = unique()
  const phone = freshPhone()
  await signIn(page, 'B')
  await addViaForm(page, { name: `First ${tag}`, phone })
  await expect(page).toHaveURL(/\/customers$/)
  await addViaForm(page, { name: `Second ${tag}`, phone })
  await expect(page.getByRole('alert')).toContainText(`There is already a customer with this phone number: First ${tag}`)
  await page.getByRole('button', { name: 'Add anyway' }).click()
  await expect(page).toHaveURL(/\/customers$/)
  await searchBox(page).fill(tag)
  await expect(rows(page)).toHaveCount(2)
})

test('pages through a long list, 50 at a time, from the real server', async ({ page }) => {
  const tag = `Paging${unique()}`
  await signIn(page, 'B')
  for (let i = 1; i <= 55; i++) {
    await made(api(page, 'POST', '/customers', { name: `${tag} ${String(i).padStart(2, '0')}`, phone: `9${String(1000000000 + i).slice(-9)}` }), 201)
  }
  await page.goto(`/customers?q=${tag}`)
  await expect(rows(page)).toHaveCount(50)
  await expect(rows(page).first()).toContainText(`${tag} 01`)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(rows(page)).toHaveCount(55)
  await expect(rows(page).last()).toContainText(`${tag} 55`)
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
})

test('another business\'s customers are invisible: not in the list, not in search, and not by id', async ({ page, browser }) => {
  const tag = `Isolation${unique()}`
  // Business C creates a customer through its own session (a separate browser profile).
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  await otherPage.goto('http://localhost:5173/login')
  const cKey = test.info().project.name === 'phone' ? 'C_PHONE' : 'C_DESKTOP'
  const { acct } = await import('./support')
  await otherPage.getByLabel('Phone number').fill(acct(cKey).phone)
  await otherPage.getByLabel('Password', { exact: true }).fill(acct(cKey).password)
  await otherPage.getByRole('button', { name: 'Sign in' }).click()
  await otherPage.waitForURL((url) => url.pathname !== '/login')
  const theirs = await made(api(otherPage, 'POST', '/customers', { name: `${tag} secret client`, phone: freshPhone() }), 201)
  expect((await api(otherPage, 'GET', `/customers/${theirs.id}`)).status).toBe(200) // they can see their own

  // Business B looks for it.
  await signIn(page, 'B')
  await page.goto(`/customers?q=${tag}`)
  await expect(page.getByText(/No customers match/)).toBeVisible()
  expect((await api(page, 'GET', `/customers/${theirs.id}`)).status).toBe(404) // the same answer as "does not exist"
  const missing = await api(page, 'GET', '/customers/999999999')
  expect(missing.status).toBe(404)
  expect((await api(page, 'PATCH', `/customers/${theirs.id}`, { name: 'hijacked' })).status).toBe(404)
  await other.close()
})

test('odd text: "%" is a plain character, SQL-looking text is harmless, hostile names are shown as text', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const hostile = `<img src=x onerror="window.__pwned=1"> ${tag}`
  await made(api(page, 'POST', '/customers', { name: hostile, phone: freshPhone() }), 201)
  await made(api(page, 'POST', '/customers', { name: `100% Pure ${tag}`, phone: freshPhone() }), 201)

  await page.goto(`/customers?q=${encodeURIComponent(`<img src=x onerror="window.__pwned=1"> ${tag}`)}`)
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).first()).toContainText('<img src=x onerror="window.__pwned=1">')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await expect(page.locator('main img')).toHaveCount(0)

  // A lone "%" finds only customers that really contain a percent sign, not everyone.
  await searchBox(page).fill('%')
  await expect(rows(page).filter({ hasText: `100% Pure ${tag}` })).toHaveCount(1)
  const allCount = (await api(page, 'GET', '/customers?limit=100')).json.length
  const percentCount = await rows(page).count()
  expect(percentCount).toBeLessThan(allCount)

  await searchBox(page).fill(`'; DROP TABLE customers; --`)
  await expect(page.getByText(/No customers match/)).toBeVisible()
  expect((await api(page, 'GET', '/customers?limit=1')).status).toBe(200) // the table is still there
})

test('the server, not only the form, refuses a NUL character and a too-long name, with no crash', async ({ page }) => {
  await signIn(page, 'B')
  const nul = await api(page, 'POST', '/customers', { name: 'Bad\u0000Name', phone: freshPhone() })
  expect(nul.status).toBe(422)
  const long = await api(page, 'POST', '/customers', { name: 'x'.repeat(101), phone: freshPhone() })
  expect(long.status).toBe(422)
  const badPhone = await api(page, 'POST', '/customers', { name: 'Fine', phone: 'abc' })
  expect(badPhone.status).toBe(422)
  await page.goto('/customers/new')
  await page.getByLabel('Name', { exact: true }).fill('x'.repeat(101))
  await page.getByLabel('Phone number').fill(freshPhone())
  await page.getByRole('button', { name: 'Save customer' }).click()
  await expect(page.getByText('Use at most 100 characters.')).toBeVisible()
})

test('a phone written with +91 and dashes is saved cleaned, and the call link works', async ({ page }) => {
  const tag = unique()
  const ten = freshPhone() // a new number each run: the same number twice would (rightly) trigger the duplicate warning
  await signIn(page, 'B')
  await addViaForm(page, { name: `Plus ${tag}`, phone: `+91 ${ten.slice(0, 5)}-${ten.slice(5)}` })
  await expect(page).toHaveURL(/\/customers$/)
  await searchBox(page).fill(`Plus ${tag}`)
  await expect(page.getByRole('link', { name: `Call Plus ${tag} on +91${ten}` })).toHaveAttribute('href', `tel:+91${ten}`)
})

test('staff can add customers; a technician is steered away and refused by the server', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'S')
  await addViaForm(page, { name: `Staff added ${tag}`, phone: freshPhone() })
  await expect(page).toHaveURL(/\/customers$/)
  await expect(page.getByText(`Added Staff added ${tag}.`)).toBeVisible()

  await page.context().clearCookies()
  await signIn(page, 'T')
  await page.goto('/customers')
  await expect(page).toHaveURL(/\/today$/)
  expect((await api(page, 'GET', '/customers')).status).toBe(403)
  expect((await api(page, 'POST', '/customers', { name: 'x', phone: freshPhone() })).status).toBe(403)
})
