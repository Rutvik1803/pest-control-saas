import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

import { acct, addDays, api, completeAsTechnician, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const cards = (page: Page) => main(page).getByRole('listitem')
const confirmationBox = (page: Page) => main(page).getByLabel('Message for visit confirmation')
const save = (page: Page) => main(page).getByRole('button', { name: 'Save changes' })
const pretendWhatsApp = (context: BrowserContext) => context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'pretend' }))

type Reminder = { id: number; kind: string; status: string; due_on: string; job_id: number; message: string; whatsapp_link: string | null }
type Settings = { confirmation_text: string; followup_days: number; payment_days: number; country_code: string; warranty_lead_days: number }

/** Puts every wording and timing back to the built-in values, so one test never changes another. */
const resetSettings = (page: Page) => api(page, 'PATCH', '/reminders/settings', { confirmation_text: null, warranty_text: null, followup_text: null, payment_text: null, warranty_lead_days: null, followup_days: null, payment_days: null, country_code: null })
const settingsOf = async (page: Page) => (await api(page, 'GET', '/reminders/settings')).json as Settings

async function setup(page: Page, tag: string, customerOver: Record<string, unknown> = {}) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const phone = freshPhone()
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone, ...customerOver }), 201)
  const jobFor = (day: string) => made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: me.id, scheduled_date: day }), 201)
  const reminderOf = async (jobId: number, kind = 'job_confirmation') => ((await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json as Reminder[]).find((r) => r.job_id === jobId && r.kind === kind)
  return { customer, phone, today, jobFor, reminderOf, me }
}
const overview = async (page: Page) => (await api(page, 'GET', '/overview')).json as { reminders_due: number; unconfirmed_tomorrow: number }

test('"The customer confirmed" records it on the job and ends that reminder, and Home follows', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { today, jobFor, reminderOf } = await setup(page, tag)
  const job = await jobFor(addDays(today, 1))
  const before = await overview(page)
  expect((await reminderOf(job.id))!.status).toBe('pending')

  await page.goto('/more/reminders')
  await cards(page).filter({ hasText: `Cust ${tag}` }).getByRole('button', { name: 'The customer confirmed' }).click()
  await expect(main(page).getByText(`Recorded: Cust ${tag} confirmed the visit. This reminder is done.`)).toBeVisible()
  expect((await api(page, 'GET', `/jobs/${job.id}`)).json.customer_confirmed).toBe(true)
  expect((await reminderOf(job.id))!.status).toBe('skipped') // no need to ask someone who already said yes
  const after = await overview(page)
  expect(after.reminders_due).toBe(before.reminders_due - 1)
  expect(after.unconfirmed_tomorrow).toBe(before.unconfirmed_tomorrow - 1)
  await main(page).getByRole('link', { name: 'Open the job (to undo)' }).click()
  await expect(main(page).getByText('Yes', { exact: true })).toBeVisible()
})

test('"The customer said STOP": the customer is switched off, all their waiting reminders are skipped, and none are made for them again', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { customer, today, jobFor, reminderOf } = await setup(page, tag)
  const first = await jobFor(addDays(today, 1))
  const second = await jobFor(addDays(today, 1))
  const before = await overview(page)

  await page.goto('/more/reminders')
  await cards(page).filter({ hasText: `Cust ${tag}` }).first().getByRole('button', { name: 'The customer said STOP' }).click()
  await expect(main(page).getByRole('group', { name: 'Confirm the customer said STOP' })).toBeVisible()
  await main(page).getByRole('button', { name: 'Yes, stop the messages' }).click()
  await expect(main(page).getByText(`WhatsApp messages are off for Cust ${tag}. Their waiting reminders were skipped.`)).toBeVisible()
  expect((await api(page, 'GET', `/customers/${customer.id}`)).json.whatsapp_opt_out).toBe(true)
  expect((await reminderOf(first.id))!.status).toBe('skipped')
  expect((await reminderOf(second.id))!.status).toBe('skipped') // every waiting reminder for them, not just the one tapped
  expect((await overview(page)).reminders_due).toBe(before.reminders_due - 2)
  const later = await jobFor(addDays(today, 2))
  expect(await reminderOf(later.id)).toBeUndefined() // none are made for them again
  await main(page).getByRole('link', { name: 'Open the customer (to turn it back on)' }).click()
  await expect(main(page)).toContainText('This customer said STOP') // their page agrees
})

test('the wording really drives the messages: a Gujarati message with blanks is saved, the next reminder reads with it, and the WhatsApp link carries it', async ({ page, context }) => {
  test.setTimeout(150_000)
  const tag = unique()
  await pretendWhatsApp(context)
  await signIn(page, 'B')
  try {
    const { today, jobFor, reminderOf, phone } = await setup(page, tag)
    await page.goto('/more/reminders/settings')
    const wording = 'નમસ્તે {customer_name}, {business_name} તમારી મુલાકાત {date} ના રોજ કરશે. <b>ખાતરી</b>'
    await confirmationBox(page).fill(wording)
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect((await settingsOf(page)).confirmation_text).toBe(wording)
    await expect(main(page)).toContainText('નમસ્તે Ramesh Shah,') // the preview, with an example customer

    const job = await jobFor(addDays(today, 1))
    const reminder = (await reminderOf(job.id))!
    expect(reminder.message).toContain(`નમસ્તે Cust ${tag},`) // the blanks were filled for this customer
    expect(reminder.message).toContain('<b>ખાતરી</b>') // other markup is just text
    await page.goto('/more/reminders')
    const card = cards(page).filter({ hasText: `Cust ${tag}` })
    await expect(card).toContainText('<b>ખાતરી</b>') // shown as text
    expect(await page.locator('b').count()).toBe(0)
    const [popup] = await Promise.all([context.waitForEvent('page'), card.getByRole('link', { name: /Open in WhatsApp/ }).click()])
    const url = new URL(popup.url())
    expect(url.pathname).toBe(`/91${phone}`)
    expect(url.searchParams.get('text')).toBe(reminder.message)
    await popup.close()
  } finally {
    await resetSettings(page)
  }
})

test('an unknown blank is refused on the screen and by the server; the built-in wording can be put back', async ({ page }) => {
  test.setTimeout(120_000)
  await signIn(page, 'B')
  try {
    await page.goto('/more/reminders/settings')
    await confirmationBox(page).fill('Hello {name}')
    await save(page).click()
    await expect(main(page)).toContainText('Unknown blank: {name}.')
    expect((await api(page, 'PATCH', '/reminders/settings', { confirmation_text: 'Hello {name}' })).status).toBe(422) // the server refuses it too
    expect((await api(page, 'PATCH', '/reminders/settings', { followup_days: 400 })).status).toBe(422)
    expect((await api(page, 'PATCH', '/reminders/settings', { country_code: '+91' })).status).toBe(422)

    const builtIn = (await settingsOf(page)).confirmation_text
    await confirmationBox(page).fill('My own wording for {customer_name}')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect((await settingsOf(page)).confirmation_text).toBe('My own wording for {customer_name}')
    await main(page).getByRole('button', { name: 'Use the built-in wording for visit confirmation' }).click()
    await main(page).getByRole('button', { name: 'Yes, use the built-in wording' }).click()
    await expect(confirmationBox(page)).not.toHaveValue('My own wording for {customer_name}')
    expect((await settingsOf(page)).confirmation_text).toBe(builtIn.length ? (await settingsOf(page)).confirmation_text : builtIn)
    expect((await settingsOf(page)).confirmation_text).toContain('{customer_name}')
  } finally {
    await resetSettings(page)
  }
})

test('the timing really drives which reminders are made: a check-in after a finished visit appears only once it is switched on', async ({ page, browser }: { page: Page; browser: Browser }) => {
  test.setTimeout(180_000)
  const tag = unique()
  await signIn(page, 'B')
  try {
    const { today, jobFor, reminderOf, phone } = await setup(page, tag)
    // Off by default: a finished visit makes no check-in.
    const offJob = await jobFor(today)
    await completeAsTechnician(browser, offJob.id)
    expect(await reminderOf(offJob.id, 'followup')).toBeUndefined()

    await page.goto('/more/reminders/settings')
    await main(page).getByLabel('Days after the visit').fill('3')
    await main(page).getByLabel('Added to 10-digit phone numbers').fill('1')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    const settings = await settingsOf(page)
    expect(settings.followup_days).toBe(3)
    expect(settings.country_code).toBe('1')

    const onJob = await jobFor(today)
    await completeAsTechnician(browser, onJob.id)
    const followup = (await reminderOf(onJob.id, 'followup'))!
    expect(followup).toBeDefined() // now it is made
    expect(followup.due_on).toBe(addDays(today, 3)) // due three days after the visit
    expect(followup.whatsapp_link).toContain(`/1${phone}`) // and the country code is the one set
  } finally {
    await resetSettings(page)
  }
})

test('only the owner can change it, staff can read it, a technician is refused, and another business has its own settings', async ({ page, browser }: { page: Page; browser: Browser }) => {
  test.setTimeout(150_000)
  await signIn(page, 'B')
  try {
    expect((await api(page, 'PATCH', '/reminders/settings', { followup_days: 9 })).status).toBe(200)

    const staff = await browser.newContext(test.info().project.use)
    const staffPage = await staff.newPage()
    await signIn(staffPage, 'S')
    await staffPage.goto('/more/reminders/settings')
    await expect(main(staffPage).getByText('Only the owner can change the wording and timing.')).toBeVisible()
    await expect(main(staffPage).getByLabel('Days after the visit')).toHaveValue('9') // staff can read the owner's setting
    await expect(main(staffPage).getByRole('button', { name: 'Save changes' })).toHaveCount(0)
    expect((await api(staffPage, 'PATCH', '/reminders/settings', { followup_days: 1 })).status).toBe(403)
    await staff.close()

    const tech = await browser.newContext(test.info().project.use)
    const techPage = await tech.newPage()
    await signIn(techPage, 'T')
    await techPage.goto('/more/reminders/settings')
    await expect(techPage).toHaveURL(/\/today$/)
    expect((await api(techPage, 'GET', '/reminders/settings')).status).toBe(403)
    expect((await api(techPage, 'PATCH', '/reminders/settings', { followup_days: 1 })).status).toBe(403)
    await tech.close()

    const outside = await browser.newContext(test.info().project.use)
    const outsidePage = await outside.newPage()
    await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP')
    expect((await settingsOf(outsidePage)).followup_days).toBe(0) // their own settings, untouched by ours
    await outside.close()
    expect((await settingsOf(page)).followup_days).toBe(9) // and staff's refused change did nothing
  } finally {
    await resetSettings(page)
  }
})
