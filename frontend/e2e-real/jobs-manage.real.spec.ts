import { expect, test, type Page } from '@playwright/test'

import { addDays, api, completeAsTechnician, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const cards = (page: Page) => main(page).getByRole('listitem')

async function setup(page: Page, tag: string) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), area: 'Satellite' }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; role: string; name: string }[]
  const first = team.find((u) => u.role === 'technician')!
  // A second technician with a different pay rate, so "a new technician's rate applies" is visible.
  const second = await made(api(page, 'POST', '/users', { name: `Tech ${tag}`, phone: freshPhone(), password: `Pw-${tag}-correct-horse-9`, role: 'technician', job_cut: '333.00' }), 201)
  await made(api(page, 'PATCH', `/users/${first.id}/pay`, { job_cut: '111.00' }), 200)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const lines = [{ service_id: service.id, area_sqft: '400' }]
  const job = (over: Record<string, unknown>) => made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, ...over }), 201)
  return { service, customer, first, second, today, job }
}
const reminderOf = async (page: Page, jobId: number) => ((await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json as { job_id: number; kind: string; status: string; due_on: string }[]).find((r) => r.job_id === jobId && r.kind === 'job_confirmation')

test('moving a visit through the screen clears the confirmation and moves the reminder; the new technician\'s pay applies', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { first, second, today, job } = await setup(page, tag)
  const day = addDays(today, 5)
  const later = addDays(today, 8)
  const made1 = await job({ technician_id: first.id, scheduled_date: day })
  expect(made1.technician_cut).toBe('111.00')
  await made(api(page, 'POST', `/jobs/${made1.id}/confirm`), 200)
  expect((await reminderOf(page, made1.id))?.due_on).toBe(addDays(day, -1))

  await page.goto(`/jobs/${made1.id}`)
  await expect(main(page).getByText('Yes', { exact: true })).toBeVisible()
  await main(page).getByRole('link', { name: 'Change the technician, date or notes' }).click()
  await main(page).getByLabel('Date of the visit').fill(later)
  await main(page).getByLabel('Technician', { exact: true }).selectOption(String(second.id))
  await main(page).getByLabel('Notes for the technician').fill('Moved at the customer\'s request')
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(new RegExp(`/jobs/${made1.id}$`))
  await expect(main(page).getByText('Saved.')).toBeVisible()
  await expect(main(page).getByText('Not yet', { exact: true })).toBeVisible()
  await expect(main(page)).toContainText('₹333.00') // the owner sees the new technician's rate

  const now = (await api(page, 'GET', `/jobs/${made1.id}`)).json
  expect(now.scheduled_date).toBe(later)
  expect(now.technician.id).toBe(second.id)
  expect(now.technician_cut).toBe('333.00')
  expect(now.customer_confirmed).toBe(false)
  expect(now.notes).toBe('Moved at the customer\'s request')
  const reminder = await reminderOf(page, made1.id)
  expect(reminder?.status).toBe('pending')
  expect(reminder?.due_on).toBe(addDays(later, -1)) // the reminder follows the visit
  // A later change of the first technician's pay does not rewrite jobs already given to someone else.
  await made(api(page, 'PATCH', `/users/${first.id}/pay`, { job_cut: '999.00' }), 200)
  expect((await api(page, 'GET', `/jobs/${made1.id}`)).json.technician_cut).toBe('333.00')
})

test('scheduling a quote through the screen, then clearing is impossible but notes can be cleared', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { first, today, job } = await setup(page, tag)
  const quote = await job({ notes: 'Call before coming' })
  await page.goto(`/jobs/${quote.id}`)
  await main(page).getByRole('link', { name: 'Schedule this job' }).click()
  await main(page).getByLabel('Technician', { exact: true }).selectOption(String(first.id))
  await main(page).getByRole('button', { name: 'Tomorrow' }).click()
  await main(page).getByRole('button', { name: 'Schedule job' }).click()
  await expect(page).toHaveURL(new RegExp(`/jobs/${quote.id}$`))
  const scheduled = (await api(page, 'GET', `/jobs/${quote.id}`)).json
  expect(scheduled.status).toBe('scheduled')
  expect(scheduled.scheduled_date).toBe(addDays(today, 1))
  expect(scheduled.technician_cut).toBe('111.00')
  expect((await reminderOf(page, quote.id))?.status).toBe('pending')

  await page.goto(`/jobs/${quote.id}/edit`)
  await expect(main(page).getByRole('option', { name: 'No technician yet' })).toHaveCount(0) // a technician cannot be taken away
  await main(page).getByLabel('Notes for the technician').fill('')
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(new RegExp(`/jobs/${quote.id}$`))
  expect((await api(page, 'GET', `/jobs/${quote.id}`)).json.notes).toBeNull()
  // The server refuses to clear a technician or a date, whatever the screen offers.
  expect((await api(page, 'PATCH', `/jobs/${quote.id}`, { technician_id: null })).status).toBe(422)
  expect((await api(page, 'PATCH', `/jobs/${quote.id}`, { scheduled_date: null })).status).toBe(422)
})

test('confirming and un-confirming through the screen, and cancelling: the reminder is skipped, and the job cannot be changed again', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { first, today, job } = await setup(page, tag)
  const visit = await job({ technician_id: first.id, scheduled_date: addDays(today, 6) })
  await page.goto(`/jobs/${visit.id}`)
  await main(page).getByRole('button', { name: 'The customer confirmed the visit' }).click()
  await expect(main(page).getByText('Recorded: the customer confirmed the visit.')).toBeVisible()
  expect((await api(page, 'GET', `/jobs/${visit.id}`)).json.customer_confirmed).toBe(true)
  expect((await reminderOf(page, visit.id))?.status).toBe('skipped') // no need to ask someone who already said yes
  await main(page).getByRole('button', { name: 'Undo: the customer has not confirmed' }).click()
  await expect(main(page).getByText('Recorded: the customer has not confirmed.')).toBeVisible()
  expect((await api(page, 'GET', `/jobs/${visit.id}`)).json.customer_confirmed).toBe(false)

  await main(page).getByRole('button', { name: 'Cancel this job' }).click()
  await main(page).getByRole('button', { name: 'Yes, cancel this job' }).click()
  await expect(main(page).getByText('Job cancelled. Its WhatsApp reminders were skipped.')).toBeVisible()
  expect((await api(page, 'GET', `/jobs/${visit.id}`)).json.status).toBe('cancelled')
  expect((await reminderOf(page, visit.id))?.status).toBe('skipped')
  await expect(main(page).getByRole('region', { name: 'What you can do' })).toHaveCount(0)
  // Cancelled is final.
  expect((await api(page, 'PATCH', `/jobs/${visit.id}`, { notes: 'x' })).status).toBe(409)
  expect((await api(page, 'POST', `/jobs/${visit.id}/cancel`)).status).toBe(409)
  expect((await api(page, 'POST', `/jobs/${visit.id}/confirm`)).status).toBe(409)
  await page.goto(`/jobs/${visit.id}/edit`)
  await expect(main(page).getByRole('heading', { name: 'Cannot be changed' })).toBeVisible()
})

test('the list views show exactly what the server counts on Home, for real jobs', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { first, second, today, job } = await setup(page, tag)
  const before = (await api(page, 'GET', '/overview')).json
  await job({ technician_id: first.id, scheduled_date: today })
  const tomorrow1 = await job({ technician_id: second.id, scheduled_date: addDays(today, 1) })
  await job({ technician_id: first.id, scheduled_date: addDays(today, 1) })
  await made(api(page, 'POST', `/jobs/${tomorrow1.id}/confirm`), 200)
  await job({}) // a quote

  const overview = (await api(page, 'GET', '/overview')).json
  expect(overview.jobs_today - before.jobs_today).toBe(1)
  expect(overview.jobs_tomorrow - before.jobs_tomorrow).toBe(2)
  expect(overview.unconfirmed_tomorrow - before.unconfirmed_tomorrow).toBe(1)

  // Every Home number that links to a list shows the same count in that list (the whole business, not just this test).
  await page.goto('/')
  for (const [name, view] of [[/^\d+ visits? today/, ''], [/^\d+ visits? tomorrow(?! not)/, 'tomorrow'], [/^\d+ overdue jobs?/, 'overdue'], [/^\d+ visits? tomorrow not confirmed/, 'confirm']] as const) {
    await page.goto('/')
    const tile = main(page).getByRole('link', { name })
    if (view === 'overdue' && (await tile.count()) === 0) continue // Home leaves out a number that is zero
    const count = Number(((await tile.textContent()) ?? '').match(/^\d+/)?.[0])
    await tile.click()
    await expect(page).toHaveURL(view ? new RegExp(`\\?view=${view}$`) : /\/jobs$/)
    if (count === 0) await expect(main(page).getByText(/^(No visits|Nothing is overdue|Every visit)/)).toBeVisible()
    else await expect(cards(page)).toHaveCount(count)
  }

  // The technician filter shows only that technician's visits.
  await page.goto('/jobs?view=tomorrow')
  await main(page).getByLabel('Technician').selectOption(String(second.id))
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page).first()).toContainText(`Cust ${tag}`)
  await expect(cards(page).first()).toContainText(`Tech ${tag}`)
  await expect(cards(page).first()).toContainText('Customer confirmed')

  // The quote shows under Quotes with its price, and no call link.
  await page.goto('/jobs?view=quotes')
  const quote = cards(page).filter({ hasText: `Cust ${tag}` })
  await expect(quote).toContainText('₹1,000.00')
  await expect(quote).toContainText('Not scheduled yet')
})

test('a finished job cannot be changed or cancelled, by the screen or the server', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { first, today, job } = await setup(page, tag)
  const visit = await job({ technician_id: first.id, scheduled_date: today })
  await completeAsTechnician(browser, visit.id)
  await page.goto(`/jobs/${visit.id}`)
  await expect(main(page).locator('span', { hasText: /^Done$/ })).toBeVisible()
  await expect(main(page).getByRole('region', { name: 'What you can do' })).toHaveCount(0)
  await page.goto(`/jobs/${visit.id}/edit`)
  await expect(main(page).getByText('A finished job cannot be changed.')).toBeVisible()
  expect((await api(page, 'PATCH', `/jobs/${visit.id}`, { notes: 'x' })).status).toBe(409)
  expect((await api(page, 'POST', `/jobs/${visit.id}/cancel`)).status).toBe(409)
})

test('a job in another business is "not found" on the screen and through the server', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { first, today, job } = await setup(page, tag)
  const mine = await job({ technician_id: first.id, scheduled_date: addDays(today, 3) })

  const other = await browser.newContext()
  const otherPage = await other.newPage()
  await signIn(otherPage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP') // a different business (an account nothing else changes)
  expect((await api(otherPage, 'GET', `/jobs/${mine.id}`)).status).toBe(404)
  expect((await api(otherPage, 'PATCH', `/jobs/${mine.id}`, { notes: 'x' })).status).toBe(404)
  expect((await api(otherPage, 'POST', `/jobs/${mine.id}/cancel`)).status).toBe(404)
  expect((await api(otherPage, 'POST', `/jobs/${mine.id}/confirm`)).status).toBe(404)
  await otherPage.goto(`/jobs/${mine.id}/edit`)
  await expect(otherPage.getByRole('main').getByRole('heading', { name: 'Job not found' })).toBeVisible()
  // ...and their list never includes it, even asked for by the technician filter.
  expect((await api(otherPage, 'GET', `/jobs?technician_id=${first.id}`)).json).toEqual([])
  await other.close()
  expect((await api(page, 'GET', `/jobs/${mine.id}`)).json.status).toBe('scheduled') // untouched
})

test.describe('staff and technicians', () => {
  test('staff can change and cancel jobs but never see the technician\'s pay', async ({ page }) => {
    const tag = unique()
    await signIn(page, 'B')
    const { first, second, today, job } = await setup(page, tag)
    const visit = await job({ technician_id: first.id, scheduled_date: addDays(today, 4) })
    await page.context().clearCookies()
    await signIn(page, 'S')
    await page.goto(`/jobs/${visit.id}/edit`)
    await main(page).getByLabel('Technician', { exact: true }).selectOption(String(second.id))
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(new RegExp(`/jobs/${visit.id}$`))
    await expect(page.locator('body')).not.toContainText('333.00')
    await expect(page.locator('body')).not.toContainText('Technician pay for this job')
    const asStaff = (await api(page, 'GET', `/jobs/${visit.id}`)).json
    expect(asStaff.technician.id).toBe(second.id)
    expect(asStaff.technician_cut).toBeNull()
    await page.goto(`/jobs?view=confirm`)
    expect((await api(page, 'GET', `/jobs?technician_id=${second.id}`)).json[0]).not.toHaveProperty('technician_cut', '333.00')
  })

  test('a technician is steered away and the server refuses every job-changing call', async ({ page }) => {
    const tag = unique()
    await signIn(page, 'B')
    const { first, today, job } = await setup(page, tag)
    const visit = await job({ technician_id: first.id, scheduled_date: addDays(today, 4) })
    await page.context().clearCookies()
    await signIn(page, 'T')
    for (const path of ['/jobs', `/jobs/${visit.id}/edit`]) {
      await page.goto(path)
      await expect(page).toHaveURL(/\/today$/)
    }
    for (const [method, path, body] of [['GET', '/jobs'], ['PATCH', `/jobs/${visit.id}`, { notes: 'x' }], ['POST', `/jobs/${visit.id}/cancel`], ['POST', `/jobs/${visit.id}/confirm`], ['POST', `/jobs/${visit.id}/unconfirm`]] as const) {
      expect((await api(page, method, path, body)).status, `${method} ${path}`).toBe(403)
    }
  })
})
