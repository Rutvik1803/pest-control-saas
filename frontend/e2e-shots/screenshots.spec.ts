import { join } from 'node:path'

import type { Page } from '@playwright/test'

import { auditEntries, expect, myJob, reminder, test } from '../e2e/fixtures'

const OUT = join(import.meta.dirname, '..', '..', 'docs', 'images', 'screens')
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) })
const main = (page: Page) => page.getByRole('main')

test('home', async ({ page }) => {
  await page.goto('/')
  await expect(main(page).getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await page.waitForTimeout(400)
  await shot(page, 'home')
})

test('quote calculator with the total kept in sight', async ({ page }) => {
  await page.goto('/quote')
  await main(page).getByRole('combobox', { name: /^Service/ }).first().selectOption('1')
  await main(page).getByLabel('Area (square feet)').first().fill('1200')
  await main(page).getByRole('button', { name: 'Add another service' }).click()
  await main(page).getByRole('combobox', { name: /^Service/ }).nth(1).selectOption('2')
  await main(page).getByLabel('Area (square feet)').nth(1).fill('300')
  await expect(page.getByTestId('sticky-total')).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  await shot(page, 'quote')
})

test('a customer with warranties and visits', async ({ page }) => {
  await page.goto('/customers/2')
  await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
  await expect(main(page).getByText('Cockroach - drilling').first()).toBeVisible()
  await shot(page, 'customer')
})

test('whatsapp reminders', async ({ page, session }) => {
  session.reminders = [reminder(1), reminder(2, { customer: { id: 3, name: 'Nita Patel', phone: '9000000001', whatsapp_opt_out: false }, kind: 'warranty_expiry', scheduled_date: null })]
  session.overview = { ...session.overview, reminders_due: 2 }
  await page.goto('/more/reminders')
  await expect(main(page).getByRole('heading', { level: 1, name: 'WhatsApp reminders' })).toBeVisible()
  await shot(page, 'reminders')
})

test('warranty lookup', async ({ page }) => {
  await page.goto('/more/warranties')
  await expect(main(page).getByText('Mehul Shah').first()).toBeVisible()
  await shot(page, 'warranties')
})

test('team', async ({ page }) => {
  await page.goto('/more/team')
  await expect(main(page).getByText('Imran Khan').first()).toBeVisible()
  await shot(page, 'team')
})

test('activity log', async ({ page, session }) => {
  session.audit = auditEntries(10)
  await page.goto('/more/activity')
  await expect(main(page).getByRole('listitem').first()).toBeVisible()
  await shot(page, 'activity')
})

test("a technician's day", async ({ page, session }) => {
  session.user = { id: 3, name: 'Imran Khan', role: 'technician', business_id: 3 }
  session.myJobs = [myJob(1, { customer: { name: 'Mehul Shah', phone: '9876500002', address: '12, Shyamal Society', area: 'Satellite' } }), myJob(2, { customer: { name: 'Nita Patel', phone: '9000000001', address: '4, Bopal Heights', area: 'Bopal' }, items: [{ service_name: 'Termite - drilling', area_sqft: '900.00', warranty_months: 60 }] })]
  await page.goto('/today')
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(main(page).getByText('Mehul Shah').first()).toBeVisible()
  await shot(page, 'today')
})
