import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const price = (page: Page) => main(page).getByRole('region', { name: 'Price' })

async function quote(page: Page, serviceId: string, sqft: string, line = 0) {
  await main(page).getByRole('combobox', { name: /^Service/ }).nth(line).selectOption(serviceId)
  await main(page).getByLabel('Area (square feet)').nth(line).fill(sqft)
}

test.describe('the quote calculator', () => {
  test('shows the price for a service and an area, with the warranty', async ({ page }) => {
    await page.goto('/quote')
    await expect(main(page).getByText('Choose a service and type the square feet to see the price.')).toBeVisible()
    await quote(page, '1', '1200')
    await expect(price(page)).toContainText('Cockroach - drilling')
    await expect(price(page)).toContainText('1,200 sq ft × ₹2.50 · 24 months warranty')
    await expect(price(page)).toContainText('₹3,000.00')
    await expect(price(page)).toContainText('Total to tell the customer₹3,000.00')
    await expect(main(page)).toContainText('Nothing is saved')
  })

  test('shows exactly the server\'s rounding: half a paisa rounds up, and the total is the sum of the rounded lines', async ({ page }) => {
    await page.goto('/quote')
    await quote(page, '1', '0.01') // 0.01 sq ft x 2.50 = 0.025 -> 0.03
    await expect(price(page)).toContainText('Total to tell the customer₹0.03')
    await quote(page, '1', '850.5') // 850.50 x 2.50 = 2126.25
    await expect(price(page)).toContainText('₹2,126.25')
    await page.getByRole('button', { name: 'Add another service' }).click()
    await quote(page, '2', '0.01', 1) // 0.01 x 12.00 = 0.12
    await expect(price(page)).toContainText('Total to tell the customer₹2,126.37')
    await quote(page, '1', '3', 0) // 3 x 2.50 = 7.50; with 0.12 = 7.62
    await expect(price(page)).toContainText('Total to tell the customer₹7.62')
  })

  test('asks the server once after typing stops, never for an incomplete or invalid line', async ({ page, session }) => {
    await page.goto('/quote')
    await main(page).getByRole('combobox', { name: 'Service' }).selectOption('1')
    await main(page).getByLabel('Area (square feet)').pressSequentially('1200', { delay: 40 })
    await expect(price(page)).toContainText('₹3,000.00')
    expect(session.quoteRequests).toEqual([{ lines: [{ service_id: 1, area_sqft: '1200.00' }] }]) // exact text, no amounts sent
    session.quoteRequests.length = 0
    await main(page).getByLabel('Area (square feet)').fill('abc')
    await expect(main(page).getByText(/Enter the area in square feet/)).toBeVisible()
    await main(page).getByLabel('Area (square feet)').fill('60000')
    await expect(main(page).getByText(/at most 50,000 square feet/)).toBeVisible()
    await page.waitForTimeout(700)
    expect(session.quoteRequests).toHaveLength(0)
  })

  test('adds and removes services', async ({ page }) => {
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await page.getByRole('button', { name: 'Add another service' }).click()
    await expect(main(page).getByRole('group', { name: 'Service 2' })).toBeVisible()
    await quote(page, '2', '100', 1)
    await expect(price(page)).toContainText('₹4,200.00')
    await page.getByRole('button', { name: 'Remove service 2' }).click()
    await expect(price(page)).toContainText('Total to tell the customer₹3,000.00')
    await expect(page.getByRole('button', { name: /Remove service/ })).toHaveCount(0)
  })

  test('fits the screen with the price showing, has big controls, 16 px text, and passes the accessibility scan', async ({ page }) => {
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await expect(price(page)).toContainText('₹3,000.00')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const heights = await main(page).locator('input, select, button').evaluateAll((els) => els.map((el) => ({ name: (el.textContent || el.getAttribute('id') || '').trim().slice(0, 25), h: Math.round(el.getBoundingClientRect().height) })))
    for (const b of heights) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    const sizes = await page.locator('input, select').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16)
    expect(await scan(page)).toEqual([])
  })

  test('on a phone, everything can be scrolled clear of the bottom bar, including the button to make a job', async ({ page }) => {
    test.skip(page.viewportSize()!.width >= 768, 'phones only')
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await expect(price(page)).toContainText('₹3,000.00')
    const last = main(page).getByRole('link', { name: 'Make a job from this quote' })
    await expect(last).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const box = (await last.boundingBox())!
    const bar = (await page.locator('nav[aria-label="Main"].fixed').boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y) // not hidden behind the bottom bar
    const total = (await price(page).getByText('₹3,000.00').last().boundingBox())!
    expect(total.y).toBeGreaterThanOrEqual(0) // and the total is on the page, reachable by scrolling
  })

  test('the total stays in sight on a phone while a long list of lines is edited, just above the bottom bar; at tablet size and up it is not repeated', async ({ page }) => {
    const phone = (page.viewportSize()?.width ?? 0) < 768
    await page.goto('/quote')
    await quote(page, '1', '1200')
    for (let line = 1; line < 6; line++) {
      await main(page).getByRole('button', { name: 'Add another service' }).click()
      await quote(page, '1', '1000', line)
    }
    await expect(price(page)).toContainText('Total to tell the customer')
    const bar = page.getByTestId('sticky-total')
    if (!phone) {
      await expect(bar).toBeHidden()
      return
    }
    // Back at the first line (the price box is far below it): the total is still on screen, above the bottom menu.
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(bar).toBeInViewport({ ratio: 1 })
    await expect(bar).toContainText('Total')
    await expect(bar).toContainText(/₹[\d,]+\.\d\d/)
    const barBox = (await bar.boundingBox())!
    const menu = (await page.locator('nav[aria-label="Main"].fixed').boundingBox())!
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(menu.y + 1) // not behind the bottom bar
    // The same number as the Price box, and the bar is not announced a second time.
    const boxTotal = (await price(page).locator('p', { hasText: 'Total to tell the customer' }).innerText()).replace('Total to tell the customer', '').trim()
    expect((await bar.innerText()).replace('Total', '').trim()).toBe(boxTotal)
    await expect(bar).toHaveAttribute('aria-hidden', 'true')
    // And at the very end of the page it does not hide the button to make a job.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const job = (await main(page).getByRole('link', { name: 'Make a job from this quote' }).boundingBox())!
    expect(job.y + job.height).toBeLessThanOrEqual((await bar.boundingBox())!.y + 1)
  })

  test('a very long service name does not push the calculator or the price off the screen', async ({ page, session }) => {
    const long = 'Verylongunbrokenservicenamewithoutanyspacesthatwouldpushthepageoffthescreen'.repeat(2)
    session.services = session.services.map((v) => (v.id === 1 ? { ...v, name: long } : v))
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await expect(price(page)).toContainText(long)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })

  test('says so when the price list is empty, and shows a fixed sentence when the server fails', async ({ page, session }) => {
    session.services = []
    await page.goto('/quote')
    await expect(page.getByText(/The price list is empty/)).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Add a service' })).toHaveAttribute('href', '/prices/new')
    expect(await scan(page)).toEqual([])
    session.services = [{ id: 1, name: 'Cockroach - drilling', pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24, is_active: true }]
    session.quoteStatus = 500
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(main(page)).not.toContainText(/secret|pg_hba/)
  })

  test('shows the server\'s message if a service was switched off meanwhile', async ({ page, session }) => {
    await page.goto('/quote')
    await main(page).getByRole('combobox', { name: 'Service' }).selectOption('1')
    session.services.find((s) => s.id === 1)!.is_active = false // switched off by the owner while this page is open
    await main(page).getByLabel('Area (square feet)').fill('1200')
    await expect(main(page).getByRole('alert')).toContainText('Service not found (line 1).')
  })

  test('the keyboard can do it: Tab to the area, type, and the price appears', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/quote')
    const select = main(page).getByRole('combobox', { name: 'Service' })
    await select.focus()
    await select.selectOption('1') // a native drop-down is operated by the system's own picker
    await page.keyboard.press('Tab')
    await expect(main(page).getByLabel('Area (square feet)')).toBeFocused()
    await page.keyboard.type('1200')
    await expect(price(page)).toContainText('₹3,000.00')
  })
})

test.describe('technician pay', () => {
  test('the owner can choose a technician to see their pay and what the business keeps', async ({ page, session }) => {
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await expect(price(page)).toContainText('₹3,000.00')
    await expect(price(page)).not.toContainText('Technician pay')
    const select = main(page).getByRole('combobox', { name: 'Show technician pay (optional)' })
    await expect(select.getByRole('option')).toHaveText(['No technician', 'Imran Khan', 'Zubin Mistry'])
    await select.selectOption('3')
    await expect(price(page)).toContainText('Technician pay₹150.00')
    await expect(price(page)).toContainText('You keep₹2,850.00')
    expect(session.quoteRequests.at(-1)).toEqual({ lines: [{ service_id: 1, area_sqft: '1200.00' }], technician_id: 3 })
    await select.selectOption('')
    await expect(price(page)).not.toContainText('Technician pay')
    expect(await scan(page)).toEqual([])
  })

  test('while a new price is being worked out, the old one stays fully readable and says it is updating', async ({ page, session }) => {
    await page.goto('/quote')
    await quote(page, '1', '1200')
    await expect(price(page)).toContainText('₹3,000.00')
    session.quoteDelayMs = 2500
    await main(page).getByLabel('Area (square feet)').fill('1300')
    await expect(price(page)).toContainText('Updating…')
    await expect(price(page)).toHaveAttribute('aria-busy', 'true')
    expect(await scan(page)).toEqual([]) // no faded text: the contrast rules hold while updating too
    await expect(price(page)).toContainText('₹3,250.00', { timeout: 8000 })
    await expect(price(page)).not.toContainText('Updating…')
  })

  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can calculate prices but never see or ask for technician pay', async ({ page, session }) => {
      await page.goto('/quote')
      await quote(page, '1', '1200')
      await expect(price(page)).toContainText('₹3,000.00')
      await expect(main(page).getByRole('combobox', { name: /technician/i })).toHaveCount(0)
      await expect(page.locator('body')).not.toContainText(/Technician pay|You keep/)
      expect(session.quoteRequests.every((r) => !('technician_id' in r))).toBe(true)
      const asked = await page.evaluate(async () => (await fetch('/api/quotes/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ service_id: 1, area_sqft: '10' }], technician_id: 3 }) })).status)
      expect(asked).toBe(403) // and the server refuses if asked by hand
    })
  })
})
