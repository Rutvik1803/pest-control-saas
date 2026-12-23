import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, fakeJob, test, type FakeJob } from './fixtures'

// Waits for any colour transition to finish first: axe would otherwise measure a button half-way between two colours.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))) // let the screen apply what was just done
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const chip = (page: Page, name: string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name })
const cards = (page: Page) => main(page).getByRole('listitem')

// The fake business's today is Monday 21 December 2026 (see the fake overview).
const NITA = { id: 8, name: 'Nita Patel', phone: '9000000001', area: 'Bopal' }
const SEEDED: FakeJob[] = [
  fakeJob(21, { scheduled_date: '2026-12-21' }),
  fakeJob(22, { scheduled_date: '2026-12-21', customer: NITA, technician: { id: 5, name: 'Zubin Mistry' }, customer_confirmed: true }),
  fakeJob(23, { scheduled_date: '2026-12-22' }),
  fakeJob(24, { scheduled_date: '2026-12-22', customer: NITA, customer_confirmed: true }),
  fakeJob(25, { scheduled_date: '2026-12-19', customer: NITA }),
  fakeJob(26, { status: 'quoted', scheduled_date: null, technician: null, customer: NITA, total_amount: '1500.50' }),
  fakeJob(27, { status: 'completed', scheduled_date: '2026-12-21' }),
  fakeJob(28, { status: 'cancelled', scheduled_date: '2026-12-21' }),
]

test.beforeEach(({ session }) => {
  session.jobs = SEEDED.map((j) => ({ ...j }))
})

test.describe('the jobs list', () => {
  test('opens on today: only scheduled visits for the business day, with who, where, price and confirmation', async ({ page }) => {
    await page.goto('/jobs')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
    await expect(chip(page, 'Today')).toHaveAttribute('aria-pressed', 'true')
    await expect(cards(page)).toHaveCount(2) // 21 and 22: the finished and the cancelled one are not "visits to do"
    const first = cards(page).filter({ hasText: 'Mehul Shah' })
    await expect(first).toContainText('Imran Khan · Satellite')
    await expect(first).toContainText('₹3,000.00')
    await expect(first).toContainText('Not confirmed yet')
    await expect(cards(page).filter({ hasText: 'Nita Patel' })).toContainText('Customer confirmed')
  })

  test('each view shows what it says it shows', async ({ page }) => {
    await page.goto('/jobs')
    await expect(cards(page)).toHaveCount(2)
    await chip(page, 'Tomorrow').click()
    await expect(cards(page)).toHaveCount(2)
    await expect(page).toHaveURL(/\?view=tomorrow$/)
    await chip(page, 'To confirm').click()
    await expect(cards(page)).toHaveCount(1) // only tomorrow's visit the customer has not confirmed
    await expect(cards(page).first()).toContainText('Mehul Shah')
    await chip(page, 'Overdue').click()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('Sat, 19 Dec') // other views name the day
    await chip(page, 'Quotes').click()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('Not scheduled yet · No technician yet')
    await expect(cards(page).first()).toContainText('₹1,500.50')
    await expect(cards(page).first().getByRole('link', { name: /^Call/ })).toHaveCount(0)
  })

  test('"Pick a day" shows every job that day, finished ones too', async ({ page }) => {
    await page.goto('/jobs?view=day')
    await expect(main(page).getByText('Choose a day to see its jobs.')).toBeVisible()
    await main(page).getByLabel('Day').fill('2026-12-21')
    await expect(cards(page)).toHaveCount(4)
    await expect(cards(page).filter({ hasText: 'Done' })).toHaveCount(1)
    await expect(cards(page).filter({ hasText: 'Cancelled' })).toHaveCount(1)
    await expect(page).toHaveURL(/\?view=day&date=2026-12-21$/)
  })

  test('narrows to one technician, and the choice is in the address (so it survives a reload)', async ({ page }) => {
    await page.goto('/jobs')
    await expect(cards(page)).toHaveCount(2)
    await main(page).getByLabel('Technician').selectOption({ label: 'Zubin Mistry' })
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('Nita Patel')
    await expect(page).toHaveURL(/\?tech=5$/)
    await page.reload()
    await expect(main(page).getByLabel('Technician')).toHaveValue('5')
    await expect(cards(page)).toHaveCount(1)
  })

  test('the Home counts and the lists agree', async ({ page, session }) => {
    session.overview = { ...session.overview, overdue_jobs: 1, unconfirmed_tomorrow: 1, jobs_today: 2, jobs_tomorrow: 2 }
    await page.goto('/')
    for (const [link, view] of [[/^2 visits today/, ''], [/^2 visits tomorrow\b/, 'tomorrow'], [/^1 overdue job/, 'overdue'], [/^1 visit tomorrow not confirmed/, 'confirm']] as const) {
      await page.goto('/')
      const tile = main(page).getByRole('link', { name: link })
      const count = Number(((await tile.textContent()) ?? '').match(/^\d+/)?.[0])
      await tile.click()
      await expect(page).toHaveURL(view ? new RegExp(`\\?view=${view}$`) : /\/jobs$/)
      await expect(cards(page)).toHaveCount(count)
    }
  })

  test('opens a job by tapping anywhere on its card, but the call link still calls', async ({ page }) => {
    await page.goto('/jobs')
    const card = cards(page).filter({ hasText: 'Mehul Shah' })
    const hit = await card.getByRole('link', { name: /^Call/ }).evaluate((el) => {
      const r = el.getBoundingClientRect()
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a')?.getAttribute('href')
    })
    expect(hit).toBe('tel:9876500002')
    await card.click({ position: { x: 8, y: 8 } })
    await expect(page).toHaveURL(/\/jobs\/21$/)
  })

  test('shows 50 at a time and then more on request', async ({ page, session }) => {
    session.jobs = Array.from({ length: 53 }, (_, i) => fakeJob(300 + i, { customer: { id: 100 + i, name: `Customer ${String(i).padStart(3, '0')}`, phone: '9000000002', area: null } }))
    await page.goto('/jobs')
    await expect(cards(page)).toHaveCount(50)
    await main(page).getByRole('button', { name: 'Show more' }).click()
    await expect(cards(page)).toHaveCount(53)
    await expect(main(page).getByRole('button', { name: 'Show more' })).toHaveCount(0)
    expect(session.jobListQueries.map((q) => new URLSearchParams(q).get('offset'))).toEqual(['0', '50'])
  })

  test('says "No visits today." and the like when a view is empty', async ({ page, session }) => {
    session.jobs = []
    await page.goto('/jobs')
    await expect(main(page).getByText('No visits today.')).toBeVisible()
    await chip(page, 'Overdue').click()
    await expect(main(page).getByText('Nothing is overdue.')).toBeVisible()
  })

  test('a server failure is said in a sentence, with no internal details, and can be retried', async ({ page, session }) => {
    session.historyStatus = 500
    await page.goto('/jobs')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    session.historyStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(cards(page)).toHaveCount(2)
  })

  test('shows hostile names as plain text', async ({ page, session }) => {
    session.jobs = [fakeJob(1, { customer: { id: 2, name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', area: '<b>x</b>' } })]
    await page.goto('/jobs')
    await expect(cards(page).first()).toContainText('<img src=x onerror="window.__pwned=1">')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(cards(page).first().getByRole('link', { name: /^Call/ })).toHaveCount(0)
  })

  test('very long names and areas wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.jobs = [fakeJob(1, { customer: { id: 2, name: long, phone: '9876500002', area: long }, technician: { id: 3, name: long } })]
    await page.goto('/jobs')
    await expect(cards(page)).toHaveCount(1)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan (while loading, too)', async ({ page, session }) => {
    session.jobsDelayMs = 2000
    await page.goto('/jobs')
    await expect(main(page).getByText('Loading jobs…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    await expect(cards(page)).toHaveCount(2)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    // A job's whole card is its tap area (the name link stretches over it), so the card is what is measured.
    const boxes = await main(page).locator('li, button, select, input, a[href^="tel:"], a[href="/jobs/new"]').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    await chip(page, 'Tomorrow').click()
    await expect(main(page).getByText('Updating…')).toBeVisible()
    expect(await scan(page)).toEqual([]) // the "Updating…" moment passes too
    await expect(cards(page)).toHaveCount(2)
    await chip(page, 'Pick a day').click()
    await expect(chip(page, 'Pick a day')).toHaveAttribute('aria-pressed', 'true')
    expect(await scan(page)).toEqual([])
  })

  test('the keyboard can do everything: Tab to a view, press it, Tab to a job and open it', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/jobs')
    await chip(page, 'Tomorrow').focus()
    await page.keyboard.press('Enter')
    await expect(chip(page, 'Tomorrow')).toHaveAttribute('aria-pressed', 'true')
    await expect(cards(page)).toHaveCount(2)
    await cards(page).first().getByRole('link', { name: 'Mehul Shah', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/jobs\/23$/)
  })
})

test.describe('who can see the list', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can see and use it', async ({ page }) => {
      await page.goto('/jobs')
      await expect(cards(page)).toHaveCount(2)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server would refuse anyway', async ({ page }) => {
      await page.goto('/jobs')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/jobs')).status)).toBe(403)
    })
  })
})
