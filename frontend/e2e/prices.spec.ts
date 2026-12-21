import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const rows = (page: Page) => main(page).getByRole('list').getByRole('listitem')

test.describe('the price list', () => {
  test('shows each service with its price, and lets the owner add and edit', async ({ page }) => {
    await page.goto('/prices')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Price list' })).toBeVisible()
    await expect(rows(page)).toHaveCount(2) // the switched-off one is hidden
    await expect(rows(page).first()).toContainText('Cockroach - drilling')
    await expect(rows(page).first()).toContainText('₹2.50 per sq ft · Cockroach')
    await expect(rows(page).first()).toContainText('24 months warranty')
    await expect(main(page).getByRole('link', { name: /add service/i })).toHaveAttribute('href', '/prices/new')
    await expect(main(page).getByRole('link', { name: 'Edit Cockroach - drilling' })).toHaveAttribute('href', '/prices/1/edit')
  })

  test('fits the screen, has big tap targets, and passes the accessibility scan', async ({ page }) => {
    await page.goto('/prices')
    await expect(rows(page)).toHaveCount(2)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const boxes = await main(page).locator('a, button, label:has(input)').evaluateAll((els) => els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })))
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    expect(await scan(page)).toEqual([])
  })

  test('shows switched-off services only when asked', async ({ page }) => {
    await page.goto('/prices')
    await main(page).getByRole('checkbox', { name: 'Show services that are switched off' }).check()
    await expect(rows(page)).toHaveCount(3)
    await expect(rows(page).filter({ hasText: 'Gel (old)' })).toContainText('Switched off')
  })

  test('says what to do when the list is empty, and shows a fixed sentence on a server error', async ({ page, session }) => {
    session.services = []
    await page.goto('/prices')
    await expect(page.getByText(/No services yet. Add the services you sell/)).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.servicesStatus = 500
    await page.reload()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(main(page)).not.toContainText(/secret|pg_hba/)
    session.servicesStatus = 200
    session.services = [{ id: 1, name: 'X', pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0, is_active: true }]
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(rows(page)).toHaveCount(1)
  })

  test('shows a hostile service name as plain text', async ({ page, session }) => {
    session.services = [{ id: 1, name: '<img src=x onerror="window.__pwned=1">', pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0, is_active: true }]
    await page.goto('/prices')
    await expect(rows(page).first()).toContainText('<img src=x onerror="window.__pwned=1">')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(main(page).locator('img')).toHaveCount(0)
  })

  test('a very long service name wraps instead of running off the screen', async ({ page, session }) => {
    session.services = [{ id: 1, name: 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4), pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0, is_active: true }]
    await page.goto('/prices')
    await expect(rows(page)).toHaveCount(1)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })
})

test.describe('adding a service', () => {
  const fill = async (page: Page, over: { name?: string; rate?: string; months?: string } = {}) => {
    await main(page).getByLabel('Service name').fill(over.name ?? 'Rodent - traps')
    await main(page).getByRole('combobox', { name: 'What it treats' }).selectOption('rodent')
    await main(page).getByLabel('Price per square foot').fill(over.rate ?? '1.5')
    await main(page).getByLabel('Warranty (months)').fill(over.months ?? '6')
  }

  test('fits every screen, has big fields, 16 px text, and passes the accessibility scan', async ({ page }) => {
    await page.goto('/prices/new')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Add service' })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const heights = await main(page).locator('input, select, button, a').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44)
    const sizes = await page.locator('input, select').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16)
    expect(await scan(page)).toEqual([])
  })

  test('saves exact values and the new service appears in the list', async ({ page, session }) => {
    await page.goto('/prices/new')
    await fill(page)
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page).toHaveURL(/\/prices$/)
    await expect(main(page).getByRole('status').filter({ hasText: 'Saved Rodent - traps.' })).toBeVisible()
    await expect(rows(page).filter({ hasText: 'Rodent - traps' })).toContainText('₹1.50 per sq ft · Rodent')
    expect(session.servicePosts).toEqual([{ name: 'Rodent - traps', pest_type: 'rodent', rate_per_sqft: '1.50', warranty_months: 6 }])
    expect(await scan(page)).toEqual([])
  })

  test('asks for the missing pieces, accessibly, and sends nothing', async ({ page, session }) => {
    await page.goto('/prices/new')
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page.getByText('Enter the name of the service.')).toBeVisible()
    await expect(page.getByText('Choose what it treats.')).toBeVisible()
    await expect(page.getByText(/Enter a rate such as 2.50/)).toBeVisible()
    expect(session.servicePosts).toHaveLength(0)
    expect(await scan(page)).toEqual([])
  })

  test('refuses a comma, a third decimal and a rate above 1,000, with plain words', async ({ page, session }) => {
    await page.goto('/prices/new')
    await fill(page, { rate: '2,50' })
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page.getByText(/Enter a rate such as 2.50 \(up to 2 decimals, no commas\)/)).toBeVisible()
    await main(page).getByLabel('Price per square foot').fill('2.505')
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page.getByText(/Enter a rate such as 2.50/)).toBeVisible()
    await main(page).getByLabel('Price per square foot').fill('1000.01')
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page.getByText('The rate can be at most ₹1,000 per sq ft.')).toBeVisible()
    expect(session.servicePosts).toHaveLength(0)
  })

  test('says so under the name when it is already used, and keeps what was typed', async ({ page }) => {
    await page.goto('/prices/new')
    await fill(page, { name: 'Cockroach - drilling' })
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page.getByText('You already have a service with that name.')).toBeVisible()
    await expect(main(page).getByLabel('Price per square foot')).toHaveValue('1.5')
    expect(await scan(page)).toEqual([])
  })

  test('shows a reason only the server knows, under the right field', async ({ page }) => {
    await page.goto('/prices/new')
    await fill(page, { name: 'Banned name' })
    await main(page).getByRole('button', { name: 'Save service' }).click()
    await expect(page.getByText('That name cannot be used.')).toBeVisible()
  })

  test('the keyboard can do everything: Tab through the fields, Enter to save', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/prices/new')
    await main(page).getByLabel('Service name').focus()
    await page.keyboard.type('Rodent - traps')
    await page.keyboard.press('Tab')
    await expect(main(page).getByRole('combobox', { name: 'What it treats' })).toBeFocused()
    await main(page).getByRole('combobox', { name: 'What it treats' }).selectOption('rodent') // a native drop-down is operated by the system's own picker
    await page.keyboard.press('Tab')
    await expect(main(page).getByLabel('Price per square foot')).toBeFocused()
    await page.keyboard.type('1.5')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/prices$/)
    expect(session.servicePosts).toHaveLength(1)
  })
})

test.describe('changing a service', () => {
  test('explains what a new price does, sends only the price, and the list shows it', async ({ page, session }) => {
    await page.goto('/prices/1/edit')
    await expect(main(page).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    await main(page).getByLabel('Price per square foot').fill('3')
    await expect(main(page).getByRole('note')).toContainText('The price changes from ₹2.50 to ₹3.00 per sq ft. It applies to quotes made from now on. Quotes and jobs that already exist keep the price they were made with.')
    expect(await scan(page)).toEqual([])
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/prices$/)
    expect(session.servicePatches).toEqual([{ rate_per_sqft: '3.00' }])
    await expect(rows(page).filter({ hasText: 'Cockroach - drilling' })).toContainText('₹3.00 per sq ft')
  })

  test('switching a service off hides it from the list and from new quotes', async ({ page, session }) => {
    await page.goto('/prices/1/edit')
    await main(page).getByRole('checkbox', { name: /Sold now/ }).uncheck()
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/prices$/)
    expect(session.servicePatches).toEqual([{ is_active: false }])
    await expect(rows(page)).toHaveCount(1)
    await page.goto('/quote')
    await expect(main(page).getByRole('combobox', { name: 'Service' }).getByRole('option', { name: /Cockroach/ })).toHaveCount(0)
  })

  test('the page fits every screen and passes the accessibility scan, with a change showing', async ({ page }) => {
    await page.goto('/prices/2/edit')
    await main(page).getByLabel('Price per square foot').fill('15')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })

  test('says "not found" for a missing service and for an address that is not a number', async ({ page, requests }) => {
    await page.goto('/prices/999/edit')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Service not found' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    const before = requests.length
    await page.goto('/prices/abc/edit')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Service not found' })).toBeVisible()
    expect(requests.slice(before).filter((u) => /services\/abc/.test(u))).toHaveLength(0)
  })
})

test.describe('who can use it', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('see the prices but have no way to change them, and the server refuses anyway', async ({ page }) => {
      await page.goto('/prices')
      await expect(rows(page)).toHaveCount(2)
      await expect(main(page).getByRole('link', { name: /add service/i })).toHaveCount(0)
      await expect(main(page).getByRole('link', { name: /^Edit/ })).toHaveCount(0)
      await expect(main(page).getByText(/Only the owner can change prices/)).toBeVisible()
      for (const path of ['/prices/new', '/prices/1/edit']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/$/) // steered to Home
      }
      const post = await page.evaluate(async () => (await fetch('/api/services', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status)
      expect(post).toBe(403)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('never sees prices: steered away, and the server refuses', async ({ page }) => {
      for (const path of ['/prices', '/prices/new', '/quote']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/today$/)
      }
      expect(await page.evaluate(async () => (await fetch('/api/services')).status)).toBe(403)
    })
  })
})
