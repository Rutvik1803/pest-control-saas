import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, myJob, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const cards = (page: Page) => main(page).getByRole('article')

test.use({ role: 'technician' })

test.describe("the technician's day", () => {
  test('opens by itself after signing in, with the date, a summary, and every visit with what is needed at the door', async ({ page, session }) => {
    session.myJobs = [myJob(1, { notes: 'Ring the bell twice' }), myJob(2, { status: 'completed', completion_notes: 'Treated the kitchen' })]
    await page.goto('/')
    await expect(page).toHaveURL(/\/today$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
    await expect(main(page).getByText('Monday, 21 December 2026')).toBeVisible()
    await expect(main(page).getByText('1 visit to do, 1 done.')).toBeVisible()
    const first = cards(page).first()
    await expect(first).toContainText('Customer 1')
    await expect(first).toContainText('12, Shyamal Society, Satellite')
    await expect(first).toContainText('Cockroach - drilling · 1,200 sq ft')
    await expect(first).toContainText('Ring the bell twice')
    await expect(first.getByRole('link', { name: 'Call Customer 1 on 9876500002' })).toHaveAttribute('href', 'tel:9876500002')
    await expect(cards(page).nth(1)).toContainText('Done')
    await expect(cards(page).nth(1)).toContainText('Treated the kitchen')
  })

  test('visits to do come first, even when the server lists a finished one first', async ({ page, session }) => {
    session.myJobs = [myJob(1, { status: 'completed' }), myJob(2), myJob(3)]
    await page.goto('/today')
    await expect(cards(page)).toHaveCount(3)
    await expect(cards(page).nth(0)).toContainText('Customer 2')
    await expect(cards(page).nth(1)).toContainText('Customer 3')
    await expect(cards(page).nth(2)).toContainText('Customer 1')
  })

  test('says so when there is nothing today', async ({ page }) => {
    await page.goto('/today')
    await expect(main(page).getByText('No visits for you today.')).toBeVisible()
  })

  test('Refresh asks again and shows the new visits', async ({ page, session }) => {
    await page.goto('/today')
    await expect(main(page).getByText('No visits for you today.')).toBeVisible()
    const before = session.myJobsCalls // (the dev server may ask twice on the first load; only the difference matters)
    session.myJobs = [myJob(1)]
    await main(page).getByRole('button', { name: 'Refresh' }).click()
    await expect(cards(page)).toHaveCount(1)
    expect(session.myJobsCalls).toBe(before + 1)
  })

  test('a server failure is said in a sentence with no internal details, and Try again works', async ({ page, session }) => {
    session.myJobsStatus = 500
    await page.goto('/today')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    session.myJobsStatus = 200
    session.myJobs = [myJob(1)]
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(cards(page)).toHaveCount(1)
  })

  test('shows hostile text as plain text and never a broken call link', async ({ page, session }) => {
    session.myJobs = [myJob(1, { customer: { name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', address: '<script>window.__pwned=2</script>', area: null }, notes: '<b>bold</b>' })]
    await page.goto('/today')
    await expect(cards(page).first()).toContainText('<img src=x onerror="window.__pwned=1">')
    await expect(cards(page).first()).toContainText('<b>bold</b>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(cards(page).first().getByRole('link', { name: /^Call/ })).toHaveCount(0)
  })

  test('never shows a price or pay, even if the server sent one by mistake', async ({ page, session }) => {
    session.myJobs = [{ ...myJob(1), total_amount: '3000.00', technician_cut: '150.00' } as never]
    await page.goto('/today')
    await expect(cards(page)).toHaveCount(1)
    await expect(page.locator('body')).not.toContainText(/₹|3,000|150\.00/)
  })

  test('very long names, addresses and notes wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.myJobs = [myJob(1, { customer: { name: long, phone: '9876500002', address: long, area: long }, notes: long })]
    await page.goto('/today')
    await expect(cards(page)).toHaveCount(1)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan, while loading and when loaded', async ({ page, session }) => {
    session.myJobs = [myJob(1, { notes: 'Gate code 1234' }), myJob(2, { status: 'completed', completion_notes: 'Done well' }), myJob(3)]
    session.myJobsDelayMs = 2000
    await page.goto('/today')
    await expect(main(page).getByText('Loading your visits…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    await expect(cards(page)).toHaveCount(3)
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const boxes = await main(page).locator('a, button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })

  test('shows a failed state that also passes the accessibility scan', async ({ page, session }) => {
    session.myJobsStatus = 500
    await page.goto('/today')
    await expect(main(page).getByRole('alert')).toBeVisible()
    expect(await scan(page)).toEqual([])
  })

  test('the keyboard can do everything: Tab reaches Refresh and the call links', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    session.myJobs = [myJob(1)]
    await page.goto('/today')
    await expect(cards(page)).toHaveCount(1)
    const before = session.myJobsCalls
    await main(page).getByRole('button', { name: 'Refresh' }).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => session.myJobsCalls).toBe(before + 1)
    await page.keyboard.press('Tab')
    await expect(main(page).getByRole('link', { name: /^Call/ })).toBeFocused()
  })
})

test.describe('who can open it', () => {
  test.describe('the owner', () => {
    test.use({ role: 'owner' })
    test('is sent to the office home, and the server would refuse anyway', async ({ page, session }) => {
      await page.goto('/today')
      await expect(page).toHaveURL(/\/$/)
      expect(session.myJobsCalls).toBe(0)
      expect(await page.evaluate(async () => (await fetch('/api/my/jobs')).status)).toBe(403)
    })
  })
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('is sent to the office home', async ({ page, session }) => {
      await page.goto('/today')
      await expect(page).toHaveURL(/\/$/)
      expect(session.myJobsCalls).toBe(0)
    })
  })
})
