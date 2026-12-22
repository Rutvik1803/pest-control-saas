import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

import { acct, addDays, api, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const cards = (page: Page) => main(page).getByRole('listitem')
const chip = (page: Page, name: RegExp | string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name })

type Reminder = { id: number; kind: string; status: string; due_on: string; sent_at: string | null; job_id: number; message: string; whatsapp_link: string | null; link_problem: string | null; customer: { name: string; phone: string; whatsapp_opt_out: boolean } }

/** Never touch the real WhatsApp website from a test: any request to it is answered with a pretend page. */
const pretendWhatsApp = (context: BrowserContext) => context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>WhatsApp (pretend)</h1>' }))

async function setup(page: Page, tag: string, over: Record<string, unknown> = {}) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const phone = freshPhone()
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone, ...over }), 201)
  // A visit tomorrow: the server prepares a confirmation message, due today.
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: me.id, scheduled_date: addDays(today, 1) }), 201)
  const found = async () => ((await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json as Reminder[]).find((r) => r.job_id === job.id && r.kind === 'job_confirmation')
  return { customer, phone, job, found, today }
}
const due = async (page: Page) => ((await api(page, 'GET', '/overview')).json as { reminders_due: number }).reminders_due

test('the message is typed for you: the card, the WhatsApp link and what the server prepared all agree, and marking sent is recorded', async ({ page, context }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await pretendWhatsApp(context)
  await signIn(page, 'B')
  const { phone, found } = await setup(page, tag)
  const reminder = (await found())!
  expect(reminder.status).toBe('pending')
  expect(reminder.message).toContain(`Cust ${tag}`)
  expect(reminder.message).toContain(`Svc ${tag}`)
  const before = await due(page)

  await page.goto('/more/reminders')
  const card = cards(page).filter({ hasText: `Cust ${tag}` })
  await expect(card).toContainText('Visit confirmation')
  await expect(card).toContainText(reminder.message.split('\n')[0]!)
  const open = card.getByRole('link', { name: /Open in WhatsApp/ })
  await expect(open).toHaveAttribute('href', reminder.whatsapp_link!) // exactly what the server built

  const [popup] = await Promise.all([context.waitForEvent('page'), open.click()])
  const url = new URL(popup.url())
  expect(url.host).toBe('wa.me')
  expect(url.pathname).toBe(`/91${phone}`) // the country code and the customer's own number
  expect([...url.searchParams.keys()]).toEqual(['text'])
  expect(url.searchParams.get('text')).toBe(reminder.message) // the message, typed, and nothing else
  await popup.close()

  await card.getByRole('button', { name: 'I sent it' }).click()
  await expect(main(page).getByText(`Marked as sent: Cust ${tag}.`)).toBeVisible()
  const sent = (await found())!
  expect(sent.status).toBe('sent')
  expect(sent.sent_at).not.toBeNull()
  expect(await due(page)).toBe(before - 1) // Home's count followed
  expect((await api(page, 'POST', `/reminders/${reminder.id}/sent`)).status).toBe(409) // a second "sent" is refused and changes nothing
  await chip(page, 'Sent').click()
  await expect(cards(page).filter({ hasText: `Cust ${tag}` })).toContainText('Sent on')

  await cards(page).filter({ hasText: `Cust ${tag}` }).getByRole('button', { name: 'Not sent after all' }).click()
  await expect(main(page).getByText(`Put back to send: Cust ${tag}.`)).toBeVisible()
  expect((await found())!.status).toBe('pending')
  expect(await due(page)).toBe(before)
})

test('skipping and putting back, and the quick Undo after a tap', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { found } = await setup(page, tag)
  const before = await due(page)
  await page.goto('/more/reminders')
  await cards(page).filter({ hasText: `Cust ${tag}` }).getByRole('button', { name: 'Skip' }).click()
  await expect(main(page).getByText(`Skipped: Cust ${tag}.`)).toBeVisible()
  expect((await found())!.status).toBe('skipped')
  expect(await due(page)).toBe(before - 1)
  await main(page).getByRole('button', { name: 'Undo' }).click()
  await expect(main(page).getByText('Put back to send.')).toBeVisible()
  expect((await found())!.status).toBe('pending')
  expect(await due(page)).toBe(before)
})

test('a hostile customer name cannot change the WhatsApp link or run anything', async ({ page, context }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await pretendWhatsApp(context)
  await signIn(page, 'B')
  const name = `Cust ${tag} & text=evil #frag <script>window.__pwned=1</script>`
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const customer = await made(api(page, 'POST', '/customers', { name, phone: freshPhone() }), 201)
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: me.id, scheduled_date: addDays(today, 1) }), 201)
  const reminder = ((await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json as Reminder[]).find((r) => r.job_id === job.id)!

  await page.goto('/more/reminders')
  const card = cards(page).filter({ hasText: `Cust ${tag}` })
  await expect(card).toContainText('<script>window.__pwned=1</script>') // shown as text
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  const [popup] = await Promise.all([context.waitForEvent('page'), card.getByRole('link', { name: /Open in WhatsApp/ }).click()])
  const url = new URL(popup.url())
  expect([...url.searchParams.keys()]).toEqual(['text']) // the "& text=evil #frag" stayed inside the message
  expect(url.hash).toBe('')
  expect(url.searchParams.get('text')).toBe(reminder.message)
  expect(url.searchParams.get('text')).toContain('& text=evil #frag')
  await popup.close()
})

test('a number WhatsApp cannot use says why, with no link, and a way to fix it', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { found, customer } = await setup(page, tag, { phone: '123456' })
  const reminder = (await found())!
  expect(reminder.whatsapp_link).toBeNull()
  expect(reminder.link_problem).toContain('too short or not valid')
  await page.goto('/more/reminders')
  const card = cards(page).filter({ hasText: `Cust ${tag}` })
  await expect(card).toContainText('too short or not valid for WhatsApp')
  await expect(card.getByRole('link', { name: /Open in WhatsApp/ })).toHaveCount(0)
  await card.getByRole('link', { name: 'Fix the number' }).click()
  await expect(page).toHaveURL(new RegExp(`/customers/${customer.id}/edit$`))
})

test('a customer who said STOP gets no reminders made for them', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { found } = await setup(page, tag, { whatsapp_opt_out: true })
  expect(await found()).toBeUndefined() // none created
  await page.goto('/more/reminders')
  await expect(main(page).getByText(`Cust ${tag}`)).toHaveCount(0)
})

test('only the office, and only your own business: staff can handle them, a technician is steered away, another business sees nothing', async ({ page, browser }: { page: Page; browser: Browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { found } = await setup(page, tag)
  const reminder = (await found())!

  const staff = await browser.newContext(test.info().project.use)
  const staffPage = await staff.newPage()
  await signIn(staffPage, 'S')
  await staffPage.goto('/more/reminders')
  await cards(staffPage).filter({ hasText: `Cust ${tag}` }).getByRole('button', { name: 'Skip' }).click()
  await expect(main(staffPage).getByText(`Skipped: Cust ${tag}.`)).toBeVisible()
  await staff.close()
  expect((await found())!.status).toBe('skipped')
  await made(api(page, 'POST', `/reminders/${reminder.id}/reopen`), 200)

  const tech = await browser.newContext(test.info().project.use)
  const techPage = await tech.newPage()
  await signIn(techPage, 'T')
  await techPage.goto('/more/reminders')
  await expect(techPage).toHaveURL(/\/today$/)
  for (const [method, path] of [['GET', '/reminders'], ['POST', `/reminders/${reminder.id}/sent`], ['POST', `/reminders/${reminder.id}/skip`], ['POST', `/reminders/${reminder.id}/reopen`]] as const) {
    expect((await api(techPage, method, path)).status, `${method} ${path}`).toBe(403)
  }
  await tech.close()

  const outside = await browser.newContext(test.info().project.use)
  const outsidePage = await outside.newPage()
  await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP')
  expect(((await api(outsidePage, 'GET', '/reminders?status=all&when=all&limit=100')).json as Reminder[]).some((r) => r.id === reminder.id)).toBe(false)
  for (const action of ['sent', 'skip', 'reopen']) expect((await api(outsidePage, 'POST', `/reminders/${reminder.id}/${action}`)).status, action).toBe(404)
  await outsidePage.goto('/more/reminders')
  await chip(outsidePage, 'Coming up').click()
  await expect(main(outsidePage).getByText(`Cust ${tag}`)).toHaveCount(0)
  await outside.close()
  expect((await found())!.status).toBe('pending') // all of that changed nothing
})
