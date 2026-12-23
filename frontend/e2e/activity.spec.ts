import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { auditEntries, expect, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const entries = (page: Page) => main(page).getByRole('listitem')
const action = (page: Page) => main(page).getByLabel('What was done', { exact: true })
const who = (page: Page) => main(page).getByLabel('Who did it', { exact: true })

test.describe('the activity log', () => {
  test('is reached from More, and shows each entry as a sentence with its time, where it came from and a link', async ({ page }) => {
    await page.goto('/more')
    await main(page).getByRole('link', { name: /^Activity log/ }).click()
    await expect(page).toHaveURL(/\/more\/activity$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Activity log' })).toBeVisible()
    await expect(entries(page)).toHaveCount(8)
    await expect(entries(page).first()).toContainText('Asha Patel signed in.') // newest first
    await expect(entries(page).first()).toContainText(/22 Dec 2026, \d{1,2}:\d{2}\s?(am|pm) · from 203\.0\.113\.7/i)
    const paid = entries(page).filter({ hasText: 'recorded a payment (upi)' })
    await expect(paid.first().getByRole('link', { name: /^Bill \d+$/ })).toHaveAttribute('href', /^\/money\/bills\/\d+$/)
    await expect(entries(page).filter({ hasText: 'changed a technician\'s pay per job from ₹500.00 to ₹600.00' })).toBeVisible()
    await expect(entries(page).filter({ hasText: 'A wrong password was tried' })).toBeVisible()
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]:visible')).toHaveText('More') // the More tab stays lit
  })

  test('filters by what was done, by person and by day; the address keeps them and a refresh shows the same', async ({ page, session }) => {
    await page.goto('/more/activity')
    await expect(entries(page)).toHaveCount(8)
    await action(page).selectOption('login_success')
    await expect(entries(page)).toHaveCount(2)
    await action(page).selectOption('')
    await who(page).selectOption({ label: 'Imran Khan' })
    await expect(entries(page)).toHaveCount(4)
    await expect(main(page)).not.toContainText('Asha Patel signed in')
    await main(page).getByLabel('From day', { exact: true }).fill('2026-12-22')
    await main(page).getByLabel('To day', { exact: true }).fill('2026-12-22')
    await expect(page).toHaveURL(/\?user=3&from=2026-12-22&to=2026-12-22$/)
    await expect(entries(page)).toHaveCount(4)
    await page.reload()
    await expect(who(page)).toHaveValue('3')
    await expect(main(page).getByLabel('From day', { exact: true })).toHaveValue('2026-12-22')
    await expect(entries(page)).toHaveCount(4)
    await main(page).getByRole('button', { name: 'Clear the filters' }).click()
    await expect(entries(page)).toHaveCount(8)
    await expect(page).toHaveURL(/\/more\/activity$/)
    expect(session.auditQueries.some((q) => q.includes('action=login_success'))).toBe(true)
  })

  test('a day with nothing says so and offers to clear; "from" after "to" is explained and nothing is asked', async ({ page, session }) => {
    await page.goto('/more/activity')
    await expect(entries(page)).toHaveCount(8)
    await main(page).getByLabel('From day', { exact: true }).fill('2025-01-01')
    await main(page).getByLabel('To day', { exact: true }).fill('2025-01-31')
    await expect(main(page)).toContainText('Nothing matches these filters.')
    await main(page).getByLabel('From day', { exact: true }).fill('2026-12-22')
    await main(page).getByLabel('To day', { exact: true }).fill('2026-12-01')
    await expect(main(page).getByRole('alert')).toContainText('The "from" day is after the "to" day.')
    const before = session.auditQueries.length
    await page.waitForTimeout(300)
    expect(session.auditQueries.length).toBe(before)
  })

  test('odd filters in the address are cleaned out and never reach the server', async ({ page, session }) => {
    await page.goto("/more/activity?action=x'%20OR%201=1&user=abc&from=nonsense&to=2026-02-31")
    await expect(entries(page)).toHaveCount(8)
    // (The development build starts every request twice on purpose, so compare what was asked, not how often.)
    expect([...new Set(session.auditQueries)]).toEqual(['limit=50&offset=0'])
    await expect(page).toHaveURL(/\/more\/activity$/)
  })

  test('more than 50: shows 50, then "Show more" adds the rest', async ({ page, session }) => {
    session.audit = auditEntries(57)
    await page.goto('/more/activity')
    await expect(entries(page)).toHaveCount(50)
    await main(page).getByRole('button', { name: 'Show more' }).click()
    await expect(entries(page)).toHaveCount(57)
    await expect(main(page).getByRole('button', { name: 'Show more' })).toHaveCount(0)
    expect(session.auditQueries.at(-1)).toContain('offset=50')
  })

  test('Refresh reads the log again and shows what is new', async ({ page, session }) => {
    await page.goto('/more/activity')
    await expect(entries(page)).toHaveCount(8)
    session.audit = auditEntries(10)
    await main(page).getByRole('button', { name: 'Refresh' }).click()
    await expect(entries(page)).toHaveCount(10)
  })

  test('while new filters load, the old empty answer is never shown as "nothing recorded"', async ({ page, session }) => {
    session.audit = []
    await page.goto('/more/activity')
    await expect(main(page)).toContainText('Nothing has been recorded yet.')
    session.auditDelayMs = 2000
    await action(page).selectOption('invoice_paid')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    await expect(main(page)).not.toContainText('Nothing has been recorded yet')
    await expect(main(page)).not.toContainText('Nothing matches')
    await expect(main(page)).toContainText('Nothing matches these filters.')
  })

  test('a server failure shows one plain sentence (never the server\'s own words) and Try again works', async ({ page, session }) => {
    session.auditStatus = 500
    await page.goto('/more/activity')
    await expect(main(page).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    session.auditStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(entries(page)).toHaveCount(8)
  })

  test('hostile names and very long words stay inside the screen as plain text', async ({ page, session }) => {
    const long = 'Verylongunbrokenwordwithoutanyspacesthatwouldpushthepageoffthescreen'.repeat(3)
    session.audit = [{ ...auditEntries(1)[0]!, user: { id: 1, name: `<img src=x onerror=window.__pwned=1>${long}` }, ip: long }]
    await page.goto('/more/activity')
    await expect(entries(page)).toHaveCount(1)
    await expect(main(page)).toContainText('<img src=x onerror=window.__pwned=1>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await page.locator('main img').count()).toBe(0)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })

  test('fits the screen, has big tap targets and passes the accessibility scan: loading, listed, filtered, empty, a date problem', async ({ page, session }) => {
    const bigEnough = async () => {
      const boxes = await main(page).locator('a, button, input, select').evaluateAll((els) =>
        els.map((el) => ({ name: (el.getAttribute('aria-label') || el.id || el.textContent || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
      )
      for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
    session.auditDelayMs = 2000
    await page.goto('/more/activity')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.auditDelayMs = 0
    await expect(entries(page)).toHaveCount(8)
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await bigEnough()
    await action(page).selectOption('invoice_paid')
    await expect(entries(page)).toHaveCount(2)
    expect(await scan(page)).toEqual([])
    await main(page).getByLabel('From day', { exact: true }).fill('2025-01-01')
    await main(page).getByLabel('To day', { exact: true }).fill('2025-01-02')
    await expect(main(page)).toContainText('Nothing matches these filters.')
    expect(await scan(page)).toEqual([])
    await main(page).getByLabel('From day', { exact: true }).fill('2026-12-22')
    await expect(main(page).getByRole('alert')).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await bigEnough()
  })

  test('the keyboard can do everything: Tab to the filter, choose, and the list follows', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/activity')
    await action(page).focus()
    await page.keyboard.type('Wrong password tried') // typing the name of an option chooses it, without a mouse
    await expect(page).toHaveURL(/\?action=login_failed$/)
    await expect(entries(page)).toHaveCount(1)
    await main(page).getByRole('button', { name: 'Clear the filters' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/more\/activity$/)
    await expect(entries(page)).toHaveCount(8)
  })
})

test.describe('who can read the activity log', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('do not see the link, are steered away, and the server refuses anyway', async ({ page }) => {
      await page.goto('/more')
      await expect(main(page).getByRole('link', { name: /^Activity log/ })).toHaveCount(0)
      await page.goto('/more/activity')
      await expect(page).toHaveURL(/\/$/)
      expect(await page.evaluate(async () => (await fetch('/api/audit')).status)).toBe(403)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the call', async ({ page }) => {
      await page.goto('/more/activity')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/audit')).status)).toBe(403)
    })
  })
  test.describe('nobody signed in', () => {
    test.use({ role: null })
    test('is sent to sign in', async ({ page }) => {
      await page.goto('/more/activity')
      await expect(page).toHaveURL(/\/login/)
    })
  })
})
