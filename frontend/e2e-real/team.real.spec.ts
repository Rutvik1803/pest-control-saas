import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, api, freshPhone, made, signIn, signInWith } from './support'

const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const main = (page: Page) => page.getByRole('main')
const region = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true })
const PASSWORD = 'kfmq-7xtn-hpwa'

/** A second browser profile, signed in as the given person (a different phone, as in real life). */
async function asPerson(browser: Browser, phone: string, password: string) {
  const context = await browser.newContext({ baseURL: `http://localhost:${process.env['E2E_PORT'] ?? 5173}` })
  const page = await context.newPage()
  const status = await signInWith(page, phone, password)
  return { page, context, status }
}

async function addThroughScreen(page: Page, who: 'staff' | 'technician', name: string, phone: string, pay = '500') {
  await page.goto('/more/team/new')
  await main(page).getByLabel('Name', { exact: true }).fill(name)
  await main(page).getByLabel('Phone number', { exact: true }).fill(phone)
  await main(page).getByRole('radio', { name: who === 'staff' ? /Office staff/ : /Technician/ }).check()
  if (who === 'technician') await main(page).getByLabel('Pay per job (₹)', { exact: true }).fill(pay)
  await main(page).getByLabel('First password', { exact: true }).fill(PASSWORD)
  await main(page).getByRole('button', { name: 'Add this person' }).click()
  await expect(page).toHaveURL(/\/more\/team$/)
}
const findMember = async (page: Page, phone: string) => (await api(page, 'GET', '/users')).json.find((u: { phone: string }) => u.phone === phone)

test('adds office staff through the screen; they can sign in with the password chosen, see no team, and the list never carries a password', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const phone = freshPhone()
  await addThroughScreen(page, 'staff', `Staff ${tag}`, phone)
  await expect(main(page).getByText(new RegExp(`Added Staff ${tag}\\. Tell them`))).toBeVisible()
  await expect(main(page).getByRole('listitem').filter({ hasText: `Staff ${tag}` })).toContainText('Office staff')

  const row = await findMember(page, phone)
  expect(row).toMatchObject({ name: `Staff ${tag}`, role: 'staff', is_active: true, job_cut: '0.00' })
  expect(Object.keys(row).sort()).toEqual(['created_at', 'id', 'is_active', 'job_cut', 'name', 'phone', 'role']) // no password, no hash

  const staff = await asPerson(browser, phone, PASSWORD)
  expect(staff.status).toBe(200)
  await expect(staff.page).toHaveURL(/\/$/) // office staff land on Home
  await staff.page.goto('/more')
  await expect(main(staff.page).getByRole('link', { name: /^Team/ })).toHaveCount(0)
  await staff.page.goto('/more/team')
  await expect(staff.page).toHaveURL(/\/$/)
  expect((await api(staff.page, 'GET', '/users')).status).toBe(403)
  await staff.context.close()
})

test('adds a technician with an exact pay; they sign in to their own page, can be given jobs at once, and a pay change leaves existing jobs alone', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const phone = freshPhone()
  await addThroughScreen(page, 'technician', `Tech ${tag}`, phone, '650.5')
  await expect(main(page).getByRole('listitem').filter({ hasText: `Tech ${tag}` })).toContainText('Pay per job: ₹650.50')
  const row = await findMember(page, phone)
  expect(row).toMatchObject({ role: 'technician', job_cut: '650.50', is_active: true })
  expect((await api(page, 'GET', '/technicians')).json.map((t: { id: number }) => t.id)).toContain(row.id)

  const tech = await asPerson(browser, phone, PASSWORD)
  expect(tech.status).toBe(200)
  await expect(tech.page).toHaveURL(/\/today$/)
  await tech.context.close()

  // A job made before the pay change keeps the pay it was given; one made after gets the new pay.
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 12 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone() }), 201)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const before = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: row.id, scheduled_date: today }), 201)
  expect(before.technician_cut).toBe('650.50')

  await page.goto(`/more/team/${row.id}`)
  const pay = region(page, 'Pay per job')
  await expect(pay).toContainText('₹650.50')
  await pay.getByLabel('New pay per job (₹)', { exact: true }).fill('700')
  await expect(pay.getByRole('note')).toContainText('The pay changes from ₹650.50 to ₹700.00 per job.')
  await pay.getByRole('button', { name: 'Save pay' }).click()
  await expect(main(page).getByText('Pay for ' + `Tech ${tag}` + ' is now ₹700.00 per job.')).toBeVisible()
  expect((await findMember(page, phone)).job_cut).toBe('700.00')

  expect((await api(page, 'GET', `/jobs/${before.id}`)).json.technician_cut).toBe('650.50') // the old job did not change
  const after = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: row.id, scheduled_date: today }), 201)
  expect(after.technician_cut).toBe('700.00')
  await page.goto('/more/team')
  await expect(main(page).getByRole('listitem').filter({ hasText: `Tech ${tag}` })).toContainText('₹700.00')
})

test('refuses in words: a phone number already in use, a common password, a password with their phone number; nothing is added', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const before = (await api(page, 'GET', '/users')).json.length

  // The phone of the technician who already exists in this business.
  await page.goto('/more/team/new')
  await main(page).getByLabel('Name', { exact: true }).fill(`Dup ${tag}`)
  await main(page).getByLabel('Phone number', { exact: true }).fill(acct('T').phone)
  await main(page).getByRole('radio', { name: /Office staff/ }).check()
  await main(page).getByLabel('First password', { exact: true }).fill(PASSWORD)
  await main(page).getByRole('button', { name: 'Add this person' }).click()
  await expect(main(page).getByText('A user with this phone number already exists.')).toBeVisible()
  await expect(main(page).getByLabel('Name', { exact: true })).toHaveValue(`Dup ${tag}`)

  // A password the server refuses (the screen cannot know the list of common passwords).
  await main(page).getByLabel('Phone number', { exact: true }).fill(freshPhone())
  await main(page).getByLabel('First password', { exact: true }).fill('password1234')
  await main(page).getByRole('button', { name: 'Add this person' }).click()
  await expect(main(page).getByText(/too common/)).toBeVisible()
  await expect(page).toHaveURL(/\/more\/team\/new$/)

  // A password containing their number is refused by the screen first, and by the server too.
  const phone = freshPhone()
  await main(page).getByLabel('Phone number', { exact: true }).fill(phone)
  await main(page).getByLabel('First password', { exact: true }).fill(`x${phone}y`)
  await main(page).getByRole('button', { name: 'Add this person' }).click()
  await expect(main(page).getByText(/must not contain their phone number/)).toBeVisible()
  const direct = await api(page, 'POST', '/users', { name: 'X', phone, password: `x${phone}y`, role: 'staff', job_cut: '0.00' })
  expect(direct.status).toBe(422)
  expect((await api(page, 'GET', '/users')).json).toHaveLength(before)
})

test('setting a new password: the old one stops working, the new one works, and their open sessions end at once', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const phone = freshPhone()
  await addThroughScreen(page, 'staff', `Reset ${tag}`, phone)
  const row = await findMember(page, phone)

  const open = await asPerson(browser, phone, PASSWORD) // signed in on "their phone"
  expect((await api(open.page, 'GET', '/auth/me')).status).toBe(200)

  const NEW = 'mhqp-4xnt-wbke'
  await page.goto(`/more/team/${row.id}`)
  const section = region(page, 'Password')
  await section.getByLabel(`New password for Reset ${tag}`, { exact: true }).fill(NEW)
  await section.getByRole('button', { name: 'Set the password' }).click()
  await section.getByRole('button', { name: 'Yes, set the password' }).click()
  await expect(main(page).getByText(new RegExp(`New password set for Reset ${tag}\\.`))).toBeVisible()
  await expect(main(page)).not.toContainText(NEW)

  expect((await api(open.page, 'GET', '/auth/me')).status).toBe(401) // signed out of their phone
  await open.context.close()
  expect((await asPerson(browser, phone, PASSWORD).then(async (p) => { await p.context.close(); return p.status }))).toBe(401) // the old password
  const fresh = await asPerson(browser, phone, NEW)
  expect(fresh.status).toBe(200)
  await fresh.context.close()
})

test('switching access off signs them out and keeps them out of the job choosers; switching on lets them back in with the same password', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const phone = freshPhone()
  await addThroughScreen(page, 'technician', `Leaver ${tag}`, phone, '400')
  const row = await findMember(page, phone)
  const phoneSession = await asPerson(browser, phone, PASSWORD)
  expect((await api(phoneSession.page, 'GET', '/auth/me')).status).toBe(200)

  await page.goto(`/more/team/${row.id}`)
  const access = region(page, 'Access')
  await access.getByRole('button', { name: 'Switch access off' }).click()
  await access.getByRole('button', { name: 'Yes, switch it off' }).click()
  await expect(main(page).getByText(new RegExp(`Leaver ${tag}'s access is switched off`))).toBeVisible()
  expect((await findMember(page, phone)).is_active).toBe(false)
  expect((await api(phoneSession.page, 'GET', '/auth/me')).status).toBe(401) // out of their phone at once
  await phoneSession.context.close()
  expect((await asPerson(browser, phone, PASSWORD).then(async (p) => { await p.context.close(); return p.status }))).toBe(401) // cannot sign in
  expect((await api(page, 'GET', '/technicians')).json.map((t: { id: number }) => t.id)).not.toContain(row.id) // cannot be given jobs

  await page.goto('/more/team')
  await expect(region(page, 'Access switched off')).toContainText(`Leaver ${tag}`)
  await page.goto(`/more/team/${row.id}`)
  await region(page, 'Access').getByRole('button', { name: 'Switch access on' }).click()
  await expect(main(page).getByText(`Leaver ${tag} can sign in again.`)).toBeVisible()
  expect((await api(page, 'GET', '/technicians')).json.map((t: { id: number }) => t.id)).toContain(row.id)
  const back = await asPerson(browser, phone, PASSWORD)
  expect(back.status).toBe(200)
  await back.context.close()
})

test('the owner cannot switch off themselves or reset an owner, and the screen offers neither', async ({ page }) => {
  await signIn(page, 'B')
  const me = (await api(page, 'GET', '/auth/me')).json
  expect((await api(page, 'POST', `/users/${me.id}/deactivate`)).status).toBe(400)
  expect((await api(page, 'POST', `/users/${me.id}/reset-password`, { new_password: PASSWORD })).status).toBe(400)
  await page.goto(`/more/team/${me.id}`)
  await expect(region(page, 'Access')).toContainText('You cannot switch off your own access.')
  await expect(region(page, 'Access').getByRole('button')).toHaveCount(0)
  await expect(region(page, 'Password')).toContainText('You change your own password in Account.')
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0) // (no list here, only this person)
})

test('another business cannot see, change or reset this team, and its own team list has only its own people; staff and technicians are refused', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const phone = freshPhone()
  await addThroughScreen(page, 'technician', `Mine ${tag}`, phone, '300')
  const mine = await findMember(page, phone)

  const who = test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP'
  const outsider = await browser.newContext({ baseURL: `http://localhost:${process.env['E2E_PORT'] ?? 5173}` })
  const other = await outsider.newPage()
  await signIn(other, who)
  const theirs: { id: number }[] = (await api(other, 'GET', '/users')).json
  expect(theirs.map((u) => u.id)).not.toContain(mine.id) // not in their list
  expect((await api(other, 'POST', `/users/${mine.id}/deactivate`)).status).toBe(404)
  expect((await api(other, 'POST', `/users/${mine.id}/reactivate`)).status).toBe(404)
  expect((await api(other, 'PATCH', `/users/${mine.id}/pay`, { job_cut: '1.00' })).status).toBe(404)
  expect((await api(other, 'POST', `/users/${mine.id}/reset-password`, { new_password: PASSWORD })).status).toBe(404)
  await other.goto(`/more/team/${mine.id}`)
  await expect(main(other).getByRole('heading', { name: 'Person not found' })).toBeVisible() // the screen cannot find them either
  await outsider.close()

  const after = await findMember(page, phone)
  expect(after).toMatchObject({ is_active: true, job_cut: '300.00' }) // nothing changed

  // Staff and a technician in this business: steered away on the screen, refused by the server.
  for (const [who2, landing] of [['S', /\/$/], ['T', /\/today$/]] as const) {
    const context = await browser.newContext({ baseURL: `http://localhost:${process.env['E2E_PORT'] ?? 5173}` })
    const p = await context.newPage()
    await signIn(p, who2)
    await p.goto('/more/team')
    await expect(p).toHaveURL(landing)
    expect((await api(p, 'GET', '/users')).status).toBe(403)
    expect((await api(p, 'POST', `/users/${mine.id}/deactivate`)).status).toBe(403)
    await context.close()
  }
})
