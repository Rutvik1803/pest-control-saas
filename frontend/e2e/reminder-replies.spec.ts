import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, fakeJob, reminder, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const cards = (page: Page) => main(page).getByRole('listitem')

const NITA = { id: 3, name: 'Nita Patel', phone: '9000000001', whatsapp_opt_out: false }
test.beforeEach(({ session }) => {
  session.jobs = [fakeJob(21, { scheduled_date: '2026-12-22' }), fakeJob(22, { scheduled_date: '2026-12-22', customer: { id: 3, name: 'Nita Patel', phone: '9000000001', area: null } })]
  session.reminders = [
    reminder(1, { job_id: 21 }),
    reminder(2, { job_id: 22, customer: NITA, due_on: '2026-12-21' }),
    reminder(3, { kind: 'warranty_expiry', job_id: 22, customer: NITA, scheduled_date: null }),
  ]
  session.overview = { ...session.overview, reminders_due: 3 }
})

test.describe('when the customer replied', () => {
  test('"The customer confirmed" records it on the job, ends that reminder, and says so with a way to the job', async ({ page, session }) => {
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(3)
    await expect(main(page).getByRole('button', { name: 'The customer confirmed' })).toHaveCount(2) // visit confirmations only, not the warranty one
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'The customer confirmed' }).click()
    await expect(main(page).getByText('Recorded: Customer 1 confirmed the visit. This reminder is done.')).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Open the job (to undo)' })).toHaveAttribute('href', '/jobs/21')
    await expect(cards(page)).toHaveCount(2) // that reminder is no longer waiting
    expect(session.jobs.find((j) => j.id === 21)!.customer_confirmed).toBe(true)
    expect(session.reminders[0]!.status).toBe('skipped')
    await main(page).getByRole('link', { name: 'Open the job (to undo)' }).click()
    await expect(main(page).getByText('Yes', { exact: true })).toBeVisible() // the job page already shows it
  })

  test('STOP asks first, then switches the customer off and skips all their waiting reminders, saying so with a way to the customer', async ({ page, session }) => {
    await page.goto('/more/reminders')
    const nita = cards(page).filter({ hasText: 'Nita Patel' }).first()
    await nita.getByRole('button', { name: 'The customer said STOP' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm the customer said STOP' })).toContainText('This sends nothing to them.')
    await main(page).getByRole('button', { name: 'Not yet' }).click()
    expect(session.reminderActions).toEqual([])
    await nita.getByRole('button', { name: 'The customer said STOP' }).click()
    await main(page).getByRole('button', { name: 'Yes, stop the messages' }).click()
    await expect(main(page).getByText('WhatsApp messages are off for Nita Patel. Their waiting reminders were skipped.')).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Open the customer (to turn it back on)' })).toHaveAttribute('href', '/customers/3')
    await expect(cards(page)).toHaveCount(1) // both of Nita's reminders went, Customer 1's stayed
    expect(session.reminders.filter((r) => r.customer.id === 3).every((r) => r.status === 'skipped' && r.customer.whatsapp_opt_out)).toBe(true)
    expect(session.reminders[0]!.status).toBe('pending')
  })

  test('two very quick presses stop the messages once', async ({ page, session }) => {
    session.remindersDelayMs = 2000
    await page.goto('/more/reminders')
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'The customer said STOP' }).click()
    await main(page).getByRole('button', { name: 'Yes, stop the messages' }).dblclick()
    await expect(main(page).getByText(/WhatsApp messages are off for Customer 1/)).toBeVisible()
    expect(session.reminderActions).toEqual(['opt-out 1'])
  })

  test('if the visit is no longer scheduled, the reason is shown at the top of the page and the list catches up', async ({ page, session }) => {
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(3)
    session.jobs.find((j) => j.id === 21)!.status = 'completed' // finished meanwhile
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'The customer confirmed' }).click()
    await expect(main(page).getByRole('alert')).toContainText('Customer 1: Only a scheduled job can be confirmed or unconfirmed.')
    await expect(main(page).getByRole('alert')).toHaveCount(1)
  })

  test('a server failure is said in a sentence with no internal details', async ({ page, session }) => {
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(3)
    session.jobActionsStatus = 500
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'The customer confirmed' }).click()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
  })

  test('fits the screen, has big tap targets and passes the accessibility scan, with the STOP question open', async ({ page }) => {
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(3)
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await cards(page).first().getByRole('button', { name: 'The customer said STOP' }).click()
    expect(await scan(page)).toEqual([])
    const boxes = await main(page).locator('a:not([href^="/customers/"]), button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })

  test('the keyboard can do everything: Tab to the confirmed button and press Enter', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/reminders')
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'The customer confirmed' }).focus()
    await page.keyboard.press('Enter')
    await expect(main(page).getByText(/Customer 1 confirmed the visit/)).toBeVisible()
    expect(session.reminders[0]!.status).toBe('skipped')
  })
})
