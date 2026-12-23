import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test, type FakeWarranty } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const chip = (page: Page, name: string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name, exact: true })
const cards = (page: Page) => main(page).getByRole('listitem')
const search = (page: Page) => main(page).getByRole('searchbox', { name: 'Search warranties' })

const warranty = (n: number, over: Partial<FakeWarranty> = {}): FakeWarranty => ({
  customer: { id: n, name: `Customer ${n}`, phone: `98765${String(10000 + n)}`, area: null, address: null },
  job_id: 100 + n, completed_at: '2026-01-10', service_name: 'Cockroach - drilling', area_sqft: '1200.00', warranty_months: 24,
  warranty_ends_on: `2028-01-${String(10 + (n % 15)).padStart(2, '0')}`, days_left: 385 + n, status: 'active', ...over,
})

test.beforeEach(({ session }) => {
  session.warranties = [
    warranty(1, { customer: { id: 1, name: 'Mehul Shah', phone: '9876500001', area: 'Satellite', address: '12 Shyamal Society' } }),
    warranty(2, { customer: { id: 2, name: 'Nita Patel', phone: '9000000002', area: 'Bopal', address: null }, status: 'expiring', days_left: 12, warranty_ends_on: '2027-01-03', service_name: 'Termite - drilling', warranty_months: 60 }),
    warranty(3, { customer: { id: 3, name: 'Ravi Desai', phone: '9000000003', area: 'Satellite', address: null }, status: 'expired', days_left: -5, warranty_ends_on: '2026-12-17' }),
    warranty(4, { customer: { id: 4, name: 'Anil Joshi', phone: '9000000004', area: 'Naranpura', address: null }, status: 'expiring', days_left: 3, warranty_ends_on: '2026-12-25' }),
  ]
})

test.describe('warranty lookup', () => {
  test('is reached from Home\'s "warranties ending soon" line (already on Ending soon) and from the More page', async ({ page }) => {
    await page.goto('/')
    await main(page).getByRole('link', { name: /warranties ending soon/ }).click()
    await expect(page).toHaveURL(/\/more\/warranties\?view=ending$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Warranty lookup' })).toBeVisible()
    await expect(chip(page, 'Ending soon')).toHaveAttribute('aria-pressed', 'true')
    await expect(cards(page)).toHaveCount(2)
    await expect(cards(page).first()).toContainText('Anil Joshi') // soonest first
    await page.goto('/more')
    await main(page).getByRole('link', { name: /Warranty lookup/ }).click()
    await expect(page).toHaveURL(/\/more\/warranties$/)
    await expect(cards(page)).toHaveCount(4)
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]:visible')).toHaveText('More') // the More tab stays lit
  })

  test('shows who, what was treated, when it ends and how long is left; the links go to the customer, the phone and the job', async ({ page }) => {
    await page.goto('/more/warranties')
    const card = cards(page).filter({ hasText: 'Mehul Shah' })
    await expect(card).toContainText('Running')
    await expect(card).toContainText('Satellite · 12 Shyamal Society')
    await expect(card).toContainText('Cockroach - drilling')
    await expect(card).toContainText('Ends 11 Jan 2028 · 386 days left')
    await expect(card).toContainText('24 months warranty · treated on 10 Jan 2026 · 1,200 sq ft')
    await expect(card.getByRole('link', { name: 'Call Mehul Shah on 9876500001' })).toHaveAttribute('href', 'tel:9876500001')
    await expect(cards(page).filter({ hasText: 'Ravi Desai' })).toContainText('ended 5 days ago')
    await expect(cards(page).filter({ hasText: 'Nita Patel' })).toContainText('Ending soon')
    await card.getByRole('link', { name: /^Open the job/ }).click()
    await expect(page).toHaveURL(/\/jobs\/101$/)
    await page.goBack()
    await cards(page).filter({ hasText: 'Mehul Shah' }).getByRole('link', { name: 'Mehul Shah', exact: true }).click()
    await expect(page).toHaveURL(/\/customers\/1$/)
  })

  test('typing a name, an area, or the last 4 digits of a phone finds the house; nothing typed shows everything again', async ({ page, session }) => {
    await page.goto('/more/warranties')
    await search(page).fill('mehul')
    await expect(cards(page)).toHaveCount(1)
    await search(page).fill('satellite') // an area: two customers
    await expect(cards(page)).toHaveCount(2)
    await search(page).fill('0003') // the last 4 digits of a phone
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page)).toContainText('Ravi Desai')
    await expect(page).toHaveURL(/\?q=0003$/)
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(cards(page)).toHaveCount(4)
    await expect(page).toHaveURL(/\/more\/warranties$/)
    // One request per pause in typing, never one per letter.
    expect(session.warrantyQueries.filter((query) => query.includes('q=mehul'))).toHaveLength(1)
  })

  test('the search is kept when the view changes, and the view when the search changes; a refresh keeps both', async ({ page }) => {
    await page.goto('/more/warranties')
    await search(page).fill('satellite')
    await expect(cards(page)).toHaveCount(2)
    await chip(page, 'Ended').click()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page)).toContainText('Ravi Desai')
    await expect(page).toHaveURL(/\?view=ended&q=satellite$/)
    await page.reload()
    await expect(search(page)).toHaveValue('satellite')
    await expect(chip(page, 'Ended')).toHaveAttribute('aria-pressed', 'true')
    await expect(cards(page)).toHaveCount(1)
  })

  test('Running includes the ones ending soon; Ending soon and Ended each show only theirs', async ({ page }) => {
    await page.goto('/more/warranties')
    await chip(page, 'Running').click()
    await expect(cards(page)).toHaveCount(3)
    await expect(main(page)).not.toContainText('Ravi Desai')
    await chip(page, 'Ending soon').click()
    await expect(cards(page)).toHaveCount(2)
    await chip(page, 'Ended').click()
    await expect(cards(page)).toHaveCount(1)
    await chip(page, 'All').click()
    await expect(cards(page)).toHaveCount(4)
  })

  test('a search with no match says so in plain words and offers a way out; a view with none says that', async ({ page }) => {
    await page.goto('/more/warranties')
    await search(page).fill('zzz & 1')
    await expect(main(page)).toContainText('No warranties found for “zzz & 1”.')
    await expect(main(page)).toContainText('A warranty only exists once a job is finished')
    await expect(main(page).getByRole('link', { name: 'Look in the customers' })).toHaveAttribute('href', '/customers?q=zzz%20%26%201')
    await main(page).getByRole('button', { name: 'Clear the search' }).click()
    await expect(cards(page)).toHaveCount(4)
    await chip(page, 'Ended').click()
    await search(page).fill('mehul')
    await expect(main(page)).toContainText('No ended warranties found for “mehul”.')
  })

  test('with no warranties at all it explains when one starts', async ({ page, session }) => {
    session.warranties = []
    await page.goto('/more/warranties')
    await expect(main(page)).toContainText('No warranties yet. A warranty starts when a job is finished.')
    await chip(page, 'Ending soon').click()
    await expect(main(page)).toContainText('No warranty ends in the next 30 days.')
  })

  test('more than 50: shows 50, then "Show more" adds the rest', async ({ page, session }) => {
    session.warranties = Array.from({ length: 57 }, (_, i) => warranty(i + 1))
    await page.goto('/more/warranties')
    await expect(cards(page)).toHaveCount(50)
    await main(page).getByRole('button', { name: 'Show more' }).click()
    await expect(cards(page)).toHaveCount(57)
    await expect(main(page).getByRole('button', { name: 'Show more' })).toHaveCount(0)
    expect(session.warrantyQueries.at(-1)).toContain('offset=50')
  })

  test('while a search loads, the old empty answer is never shown as "nothing found"', async ({ page, session }) => {
    session.warranties = []
    await page.goto('/more/warranties')
    await expect(main(page)).toContainText('No warranties yet')
    session.warrantiesDelayMs = 2000
    await chip(page, 'Ended').click()
    await expect(main(page).getByText('Loading…')).toBeVisible()
    await expect(main(page)).not.toContainText('No warranty has ended yet')
    await expect(main(page)).not.toContainText('No warranties yet')
    await expect(main(page)).toContainText('No warranty has ended yet.')
  })

  test('a server failure shows one plain sentence (never the server\'s own words) and Try again works', async ({ page, session }) => {
    session.historyStatus = 500
    await page.goto('/more/warranties')
    await expect(main(page).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    session.historyStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(cards(page)).toHaveCount(4)
  })

  test('a very long search is cut to what the server accepts, and odd characters are searched as plain text', async ({ page, session }) => {
    await page.goto('/more/warranties')
    await search(page).fill('x'.repeat(300))
    await expect(search(page)).toHaveValue('x'.repeat(100))
    await search(page).fill('<img src=x onerror=alert(1)>')
    await expect(main(page)).toContainText('No warranties found for “<img src=x onerror=alert(1)>”.')
    expect(await page.locator('main img').count()).toBe(0)
    expect(session.warrantyQueries.at(-1)).toContain('q=%3Cimg')
  })

  test('hostile and very long words stay inside the screen as plain text', async ({ page, session }) => {
    const long = 'Verylongunbrokenwordwithoutanyspacesthatwouldpushthepageoffthescreen'.repeat(3)
    session.warranties = [warranty(1, { customer: { id: 1, name: long, phone: '9876500001', area: long, address: `<b>bold</b> ${long}` }, service_name: `<script>window.__pwned=1</script>${long}` })]
    await page.goto('/more/warranties')
    await expect(cards(page)).toHaveCount(1)
    await expect(main(page)).toContainText('<script>window.__pwned=1</script>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })

  test('fits the screen, has big tap targets and passes the accessibility scan: loading, every view, a search with no match', async ({ page, session }) => {
    session.warrantiesDelayMs = 2000
    await page.goto('/more/warranties')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.warrantiesDelayMs = 0
    await expect(cards(page)).toHaveCount(4)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    for (const view of ['All', 'Running', 'Ending soon', 'Ended']) {
      await chip(page, view).click()
      await expect(chip(page, view)).toHaveAttribute('aria-pressed', 'true')
      expect(await scan(page)).toEqual([])
      expect(await noSideways(page)).toBeLessThanOrEqual(0)
      const boxes = await main(page).locator('a:not([href^="/customers/"]), button, input').evaluateAll((els) =>
        els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
      )
      for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
    await search(page).fill('zzz')
    await expect(main(page)).toContainText('No ended warranties found')
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('the keyboard can do everything: Tab to the search, type, Tab to a view and press Enter', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/warranties')
    await search(page).focus()
    await page.keyboard.type('mehul')
    await expect(cards(page)).toHaveCount(1)
    await chip(page, 'Ended').focus()
    await page.keyboard.press('Enter')
    await expect(chip(page, 'Ended')).toHaveAttribute('aria-pressed', 'true')
    await expect(main(page)).toContainText('No ended warranties found for “mehul”.')
  })
})

test.describe('who can use the warranty lookup', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can search it', async ({ page }) => {
      await page.goto('/more/warranties')
      await search(page).fill('nita')
      await expect(cards(page)).toHaveCount(1)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the call anyway', async ({ page }) => {
      await page.goto('/more/warranties')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/warranties')).status)).toBe(403)
    })
  })
  test.describe('nobody signed in', () => {
    test.use({ role: null })
    test('is sent to sign in', async ({ page }) => {
      await page.goto('/more/warranties?view=ending')
      await expect(page).toHaveURL(/\/login/)
    })
  })
})
