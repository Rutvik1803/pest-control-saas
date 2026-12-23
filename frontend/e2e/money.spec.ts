import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, fakeJob, test, type FakeInvoice } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const chip = (page: Page, name: RegExp | string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name })
const cards = (page: Page) => main(page).getByRole('listitem')

const NITA = { id: 8, name: 'Nita Patel', phone: '9000000001', area: 'Bopal' }
const invoice = (id: number, jobId: number, over: Partial<FakeInvoice> = {}): FakeInvoice => ({ id, invoice_number: `INV-${String(id).padStart(5, '0')}`, status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: jobId, ...over })

test.beforeEach(({ session }) => {
  session.jobs = [
    fakeJob(31, { status: 'completed', total_amount: '3000.00' }),                       // billed, unpaid
    fakeJob(32, { status: 'completed', customer: NITA, total_amount: '1500.50' }),        // billed, paid
    fakeJob(33, { status: 'completed', customer: NITA, total_amount: '800.00' }),         // finished, no bill yet
    fakeJob(34, { status: 'completed', total_amount: '2400.00' }),                        // finished, no bill yet
    fakeJob(35, { status: 'scheduled' }),                                                  // not finished
  ]
  session.invoices = [invoice(1, 31), invoice(2, 32, { status: 'paid', amount: '1500.50', paid_at: '2026-12-21T12:00:00Z', payment_method: 'cash' })]
  session.overview = { ...session.overview, unpaid_invoices: 1, unpaid_total: '3000.00', completed_not_invoiced: 2 }
})

test.describe('the Money page', () => {
  test('opens on what is owed, with the total and the counts, each bill opening its page', async ({ page }) => {
    await page.goto('/money')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Money' })).toBeVisible()
    await expect(main(page).getByText('₹3,000.00 still to collect')).toBeVisible()
    await expect(chip(page, 'To collect (1)')).toHaveAttribute('aria-pressed', 'true')
    await expect(chip(page, 'To bill (2)')).toBeVisible()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('INV-00001')
    await expect(cards(page).first()).toContainText('Mehul Shah')
    await expect(cards(page).first()).toContainText('Not paid yet')
    await cards(page).first().click({ position: { x: 8, y: 8 } })
    await expect(page).toHaveURL(/\/money\/bills\/1$/)
  })

  test('"Paid" shows how and when each was paid', async ({ page }) => {
    await page.goto('/money')
    await chip(page, 'Paid').click()
    await expect(page).toHaveURL(/\?view=paid$/)
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('INV-00002')
    await expect(cards(page).first()).toContainText('Paid in cash on 21 Dec 2026')
  })

  test('"To bill" lists the finished jobs with no bill, and one press makes the bill and opens it', async ({ page, session }) => {
    await page.goto('/money')
    await chip(page, /To bill/).click()
    await expect(cards(page)).toHaveCount(2) // 33 and 34: the billed ones and the unfinished one are not here
    await expect(cards(page).filter({ hasText: 'Nita Patel' })).toContainText('₹800.00')
    await main(page).getByRole('button', { name: 'Make the bill for Nita Patel' }).click()
    await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
    await expect(main(page).getByText('Bill INV-00003 made.')).toBeVisible()
    expect(session.invoiceActions).toEqual(['make 33'])
    await page.goBack()
    await expect(page).toHaveURL(/\/money\?view=bill$/)
    await expect(cards(page)).toHaveCount(1) // the job just billed is no longer on the list
    await expect(cards(page).first()).toContainText('Mehul Shah')
  })

  test('tapping a job card (not its button) opens the job', async ({ page }) => {
    await page.goto('/money?view=bill')
    await cards(page).first().click({ position: { x: 8, y: 8 } })
    await expect(page).toHaveURL(/\/jobs\/\d+$/)
  })

  test('the Home lines open the right list', async ({ page }) => {
    await page.goto('/')
    await main(page).getByRole('link', { name: /finished jobs? without a bill/ }).click()
    await expect(page).toHaveURL(/\/money\?view=bill$/)
    await expect(cards(page)).toHaveCount(2)
    await page.goto('/')
    await main(page).getByRole('link', { name: /unpaid bills?/ }).click()
    await expect(page).toHaveURL(/\/money$/)
    await expect(cards(page)).toHaveCount(1)
  })

  test('searches bills by number or customer, says when nothing matches, and clears', async ({ page, session }) => {
    session.invoices.push(invoice(3, 33, { amount: '800.00' }))
    await page.goto('/money')
    await expect(cards(page)).toHaveCount(2)
    await main(page).getByLabel('Search by bill number or customer').fill('nita')
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('INV-00003')
    await main(page).getByLabel('Search by bill number or customer').fill('inv-00001')
    await expect(cards(page).first()).toContainText('Mehul Shah')
    await main(page).getByLabel('Search by bill number or customer').fill('zzz')
    await expect(main(page).getByText('No bills match that search.')).toBeVisible()
    await main(page).getByRole('button', { name: 'Clear the search' }).click()
    await expect(cards(page)).toHaveCount(2)
    expect(session.billSearches.filter((q) => q && q !== 'nita' && q !== 'inv-00001' && q !== 'zzz')).toEqual([]) // never one request per letter
  })

  test('shows 50 at a time and then more on request', async ({ page, session }) => {
    session.jobs = Array.from({ length: 53 }, (_, i) => fakeJob(400 + i, { status: 'completed', customer: { id: 100 + i, name: `Customer ${String(i).padStart(3, '0')}`, phone: '9000000002', area: null } }))
    session.invoices = []
    session.overview = { ...session.overview, unpaid_invoices: 0, completed_not_invoiced: 53 }
    await page.goto('/money?view=bill')
    await expect(cards(page)).toHaveCount(50)
    await main(page).getByRole('button', { name: 'Show more' }).click()
    await expect(cards(page)).toHaveCount(53)
    await expect(main(page).getByRole('button', { name: 'Show more' })).toHaveCount(0)
  })

  test('says the right sentence when a list is empty', async ({ page, session }) => {
    session.invoices = []
    session.jobs = [fakeJob(35, { status: 'scheduled' })]
    session.overview = { ...session.overview, unpaid_invoices: 0, unpaid_total: '0.00', completed_not_invoiced: 0 }
    await page.goto('/money')
    await expect(main(page).getByText('No unpaid bills. Everything is collected.')).toBeVisible()
    await expect(main(page).getByText('Nothing to collect right now.')).toBeVisible()
    await chip(page, /To bill/).click()
    await expect(main(page).getByText('Every finished job has a bill.')).toBeVisible()
    await chip(page, 'Paid').click()
    await expect(main(page).getByText('No paid bills yet.')).toBeVisible()
  })

  test('a server failure is said in a sentence with no internal details, and can be retried', async ({ page, session }) => {
    session.invoicesStatus = 500
    await page.goto('/money')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    session.invoicesStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(cards(page)).toHaveCount(1)
  })

  test('shows hostile names as plain text, and very long names wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.jobs = [fakeJob(31, { status: 'completed', customer: { id: 2, name: `<img src=x onerror="window.__pwned=1"> ${long}`, phone: '9876500002', area: null } }), fakeJob(33, { status: 'completed', customer: { id: 3, name: long, phone: '9876500003', area: null } })]
    session.invoices = [invoice(1, 31)]
    await page.goto('/money')
    await expect(cards(page)).toHaveCount(1)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await chip(page, /To bill/).click()
    await expect(cards(page)).toHaveCount(1)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan in every view, loading too', async ({ page, session }) => {
    session.invoicesDelayMs = 2000
    await page.goto('/money')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.invoicesDelayMs = 0
    await expect(cards(page)).toHaveCount(1)
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    for (const view of [/To bill/, 'Paid', /To collect/]) {
      await chip(page, view).click()
      await expect(chip(page, view)).toHaveAttribute('aria-pressed', 'true')
      expect(await scan(page)).toEqual([])
      const boxes = await main(page).locator('li, button, input, a[href^="tel:"]').evaluateAll((els) =>
        els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
      )
      for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
  })

  test('the keyboard can do everything: Tab to a view, press it, Tab to Make the bill, press it', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/money')
    await chip(page, /To bill/).focus()
    await page.keyboard.press('Enter')
    await expect(chip(page, /To bill/)).toHaveAttribute('aria-pressed', 'true')
    await main(page).getByRole('button', { name: 'Make the bill for Nita Patel' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
    expect(session.invoiceActions).toEqual(['make 33'])
  })
})

test.describe('who can use Money', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can see it and make a bill', async ({ page }) => {
      await page.goto('/money?view=bill')
      await main(page).getByRole('button', { name: 'Make the bill for Nita Patel' }).click()
      await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the lists anyway', async ({ page }) => {
      await page.goto('/money')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/invoices?status=unpaid')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/jobs?status=completed&invoiced=false')).status)).toBe(403)
    })
  })
})
