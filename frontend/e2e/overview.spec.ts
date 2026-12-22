import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const TABLET_WIDTH = 768
const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const tile = (page: Page, name: RegExp) => page.getByRole('main').getByRole('link', { name })

test.describe('the home overview', () => {
  test('shows the date and every number, as tappable lines with words', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    await expect(page.getByText('Monday, 21 December 2026')).toBeVisible()
    for (const [name, href] of [
      [/^4 visits today/, '/jobs'], [/^6 visits tomorrow/, '/jobs?view=tomorrow'], [/^2 overdue jobs/, '/jobs?view=overdue'],
      [/^3 visits tomorrow not confirmed/, '/jobs?view=confirm'], [/^1 finished job without a bill/, '/money?view=bill'], [/^5 unpaid bills/, '/money'],
      [/^7 WhatsApp reminders to send/, '/more/reminders'], [/^2 warranties ending soon/, '/more/warranties?view=ending'],
    ] as const) {
      await expect(tile(page, name)).toHaveAttribute('href', href)
    }
    await expect(page.getByText('₹1,23,456.50 still to collect')).toBeVisible()
  })

  test('the owner sees what is owed to technicians', async ({ page }) => {
    await page.goto('/')
    await expect(tile(page, /owed to technicians/)).toContainText('₹4,500.00')
    await expect(tile(page, /owed to technicians/)).toContainText('For 9 finished jobs')
  })

  test.describe('as staff', () => {
    test.use({ role: 'staff' })
    test('there is no technician pay anywhere on the page', async ({ page }) => {
      await page.goto('/')
      await expect(tile(page, /^4 visits today/)).toBeVisible()
      await expect(page.getByText('Technician pay')).toHaveCount(0)
      await expect(page.getByText(/owed to technicians/)).toHaveCount(0)
      expect(await page.locator('body').innerText()).not.toMatch(/4,500/)
    })
  })

  test('says all is well when there is nothing to chase', async ({ page, session }) => {
    session.overview = { ...session.overview, overdue_jobs: 0, unconfirmed_tomorrow: 0, completed_not_invoiced: 0, unpaid_invoices: 0, unpaid_total: '0.00', reminders_due: 0, warranties_expiring: 0, technicians_owed_jobs: 0, technicians_owed_total: '0.00' }
    await page.goto('/')
    await expect(page.getByText('Nothing needs chasing right now.')).toBeVisible()
    await expect(tile(page, /owed to technicians/)).toContainText('Nothing waiting to be paid')
    expect(await scan(page)).toEqual([])
  })

  test('fits the screen, has big tap targets, and passes the accessibility scan', async ({ page }) => {
    await page.goto('/')
    await expect(tile(page, /^4 visits today/)).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const boxes = await page.getByRole('main').locator('a, button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) })),
    )
    expect(boxes.length).toBeGreaterThanOrEqual(9)
    for (const b of boxes) expect(Math.min(b.h, b.w), JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    expect(await scan(page)).toEqual([])
  })

  test('on a phone the last line can be scrolled clear of the bottom bar', async ({ page }) => {
    test.skip(page.viewportSize()!.width >= TABLET_WIDTH, 'phones only')
    await page.goto('/')
    const last = tile(page, /owed to technicians/)
    await last.scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const lastBox = (await last.boundingBox())!
    const bar = (await page.locator('nav[aria-label="Main"].fixed').boundingBox())!
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(bar.y)
  })

  test('says it is loading while it waits, accessibly', async ({ page, session }) => {
    session.overviewDelayMs = 1500
    await page.goto('/')
    await expect(page.getByRole('status')).toContainText("Loading today's overview")
    expect(await scan(page)).toEqual([])
    await expect(tile(page, /^4 visits today/)).toBeVisible({ timeout: 8000 })
    await expect(page.getByRole('status')).toHaveCount(0)
  })

  test('a server error shows a fixed sentence (never the details) and can be retried', async ({ page, session }) => {
    session.overviewStatus = 500
    await page.goto('/')
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Something went wrong on our side')
    await expect(alert).not.toContainText(/secret|pg_hba/)
    expect(await scan(page)).toEqual([])
    session.overviewStatus = 200
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(tile(page, /^4 visits today/)).toBeVisible()
  })

  test('asks the server once when it opens, and again only when told to refresh', async ({ page, session, requests }) => {
    const overviewCalls = () => requests.filter((u) => new URL(u).pathname === '/api/overview').length
    await page.goto('/')
    await expect(tile(page, /^4 visits today/)).toBeVisible()
    expect(overviewCalls()).toBe(1)
    session.overview = { ...session.overview, jobs_today: 9 }
    await page.getByRole('button', { name: 'Refresh' }).click()
    await expect(tile(page, /^9 visits today/)).toBeVisible()
    expect(overviewCalls()).toBe(2)
  })

  test('tapping a line opens that section', async ({ page }) => {
    await page.goto('/')
    await tile(page, /^2 overdue jobs/).click()
    await expect(page).toHaveURL(/\/jobs\?view=overdue$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
  })
})
