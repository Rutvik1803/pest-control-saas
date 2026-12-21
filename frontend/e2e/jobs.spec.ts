import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { customer, expect, test } from './fixtures'

const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')

async function chooseMehul(page: Page) {
  await main(page).getByLabel('Find the customer').fill('mehul')
  await main(page).getByRole('button', { name: /Mehul Shah/ }).click()
  await expect(main(page).getByRole('button', { name: 'Change customer' })).toBeVisible()
}
async function chooseWork(page: Page, serviceId = '1', sqft = '1200') {
  await main(page).getByRole('combobox', { name: 'Service' }).selectOption(serviceId)
  await main(page).getByLabel('Area (square feet)').fill(sqft)
  await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('Total to tell the customer')
}
const save = (page: Page) => main(page).getByRole('button', { name: /save as quote|schedule job/i })

test.describe('the jobs page', () => {
  test('offers a new job, and fits every screen', async ({ page }) => {
    await page.goto('/jobs')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'New job' })).toHaveAttribute('href', '/jobs/new')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })
})

test.describe('making a job', () => {
  test('a quote: choose the customer and the work, save, and the job page shows it', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await chooseMehul(page)
    await chooseWork(page)
    await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('₹3,000.00')
    await save(page).click()
    await expect(page).toHaveURL(/\/jobs\/\d+$/)
    await expect(main(page).getByRole('status').filter({ hasText: 'Quote saved. Add a technician and a date to schedule it.' })).toBeVisible()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Not scheduled yet' })).toBeVisible()
    await expect(main(page).getByText('No technician yet')).toBeVisible()
    await expect(main(page)).toContainText('₹3,000.00')
    expect(session.jobPosts).toEqual([{ customer_id: 2, lines: [{ service_id: 1, area_sqft: '1200.00' }] }]) // exactly what was chosen
    expect(await scan(page)).toEqual([])
  })

  test('scheduled: a technician and a date, with notes, and the job page shows who and when', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await chooseMehul(page)
    await chooseWork(page)
    await main(page).getByRole('combobox', { name: 'Technician' }).selectOption('3')
    await main(page).getByRole('button', { name: 'Tomorrow' }).click()
    await expect(main(page).getByRole('status').filter({ hasText: 'This will be scheduled for Tuesday, 22 December 2026 with Imran Khan' })).toBeVisible()
    await main(page).getByLabel('Notes for the technician (optional)').fill('Ring the bell twice')
    await main(page).getByRole('button', { name: 'Schedule job' }).click()
    await expect(page).toHaveURL(/\/jobs\/\d+$/)
    await expect(main(page).getByRole('status').filter({ hasText: 'Job scheduled.' })).toBeVisible()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Tuesday, 22 December 2026' })).toBeVisible()
    await expect(main(page).getByText('Imran Khan')).toBeVisible()
    await expect(main(page).getByText('Ring the bell twice')).toBeVisible()
    await expect(main(page).getByText('Technician pay for this job')).toBeVisible() // the owner sees it
    expect(session.jobPosts).toEqual([{ customer_id: 2, lines: [{ service_id: 1, area_sqft: '1200.00' }], technician_id: 3, scheduled_date: '2026-12-22', notes: 'Ring the bell twice' }])
    await page.reload()
    await expect(main(page).getByText('Job scheduled.')).toHaveCount(0) // one time only (checked once the page is drawn)
  })

  test('opened from a customer\'s page, the customer is already chosen', async ({ page }) => {
    await page.goto('/customers/2')
    await main(page).getByRole('link', { name: 'New job' }).click()
    await expect(page).toHaveURL(/\/jobs\/new\?customer=2$/)
    await expect(main(page).getByText('Mehul Shah')).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Change customer' })).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/customers/2')
  })

  test('opened from the quote calculator, the services and areas come along', async ({ page }) => {
    await page.goto('/quote')
    await main(page).getByRole('combobox', { name: 'Service' }).selectOption('2')
    await main(page).getByLabel('Area (square feet)').fill('850.5')
    await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('₹10,206.00')
    await main(page).getByRole('link', { name: 'Make a job from this quote' }).click()
    await expect(page).toHaveURL(/\/jobs\/new$/)
    await expect(main(page).getByRole('combobox', { name: 'Service' })).toHaveValue('2')
    await expect(main(page).getByLabel('Area (square feet)')).toHaveValue('850.50')
    await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('Total to tell the customer₹10,206.00')
  })

  test('asks for what is missing, accessibly, and sends nothing', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await save(page).click()
    await expect(main(page).getByText('Choose the customer.')).toBeVisible()
    await expect(main(page).getByText('Choose a service and type the square feet for every service.')).toBeVisible()
    expect(session.jobPosts).toHaveLength(0)
    expect(await scan(page)).toEqual([])
  })

  test('refuses a past date and a date more than a year ahead as soon as it is chosen', async ({ page }) => {
    await page.goto('/jobs/new')
    await expect(main(page).getByLabel('Date of the visit')).toHaveAttribute('min', '2026-12-21')
    await main(page).getByLabel('Date of the visit').fill('2026-12-20')
    await expect(main(page).getByText('The date cannot be in the past.')).toBeVisible()
    expect(await scan(page)).toEqual([])
    await main(page).getByLabel('Date of the visit').fill('2028-06-01')
    await expect(main(page).getByText('The date cannot be more than a year away.')).toBeVisible()
    await main(page).getByLabel('Date of the visit').fill('2026-12-25')
    await expect(main(page).getByText(/The date cannot be/)).toHaveCount(0)
  })

  test('finding a customer: nobody matches (and a way to add one), an erased customer is never offered', async ({ page, session }) => {
    session.customers.push(customer(9, { name: 'Erased customer #9', phone: '' }))
    await page.goto('/jobs/new')
    await main(page).getByLabel('Find the customer').fill('zzzz')
    await expect(main(page).getByText(/No customer matches/)).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Add a new customer' })).toHaveAttribute('href', '/customers/new')
    await main(page).getByLabel('Find the customer').fill('erased')
    await expect(main(page).getByText(/No customer matches/)).toBeVisible()
    await main(page).getByLabel('Find the customer').fill('mehul')
    await expect(main(page).getByRole('button', { name: /Mehul Shah/ })).toBeVisible()
  })

  test('the keyboard can choose a customer: type, Tab to a result, Enter', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/jobs/new')
    await main(page).getByLabel('Find the customer').fill('mehul')
    await expect(main(page).getByRole('button', { name: /Mehul Shah/ })).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(main(page).getByRole('button', { name: /Mehul Shah/ })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(main(page).getByRole('button', { name: 'Change customer' })).toBeVisible()
  })

  test('a server error shows a fixed sentence (never the details), and saving again works once it recovers', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await chooseMehul(page)
    await chooseWork(page)
    session.jobsStatus = 500
    await save(page).click()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(main(page)).not.toContainText(/secret|pg_hba/)
    expect(await scan(page)).toEqual([])
    session.jobsStatus = 200
    await save(page).click()
    await expect(page).toHaveURL(/\/jobs\/\d+$/)
  })

  test('a customer who was erased meanwhile is refused with the server\'s words, on the customer card', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await chooseMehul(page)
    await chooseWork(page)
    session.customers.find((c) => c.id === 2)!.name = 'Erased customer #2' // erased by someone else while this form was open
    await save(page).click()
    await expect(main(page).getByRole('alert')).toContainText("This customer's data was erased. Add them as a new customer instead.")
    await expect(main(page).getByRole('button', { name: 'Change customer' })).toBeVisible() // and the customer can be changed
    expect(await scan(page)).toEqual([])
  })

  test('fits the screen, has big controls, 16 px text, and passes the accessibility scan, with a price and a schedule showing', async ({ page }) => {
    await page.goto('/jobs/new')
    await chooseMehul(page)
    await chooseWork(page)
    await main(page).getByRole('combobox', { name: 'Technician' }).selectOption('5')
    await main(page).getByRole('button', { name: 'Today' }).click()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const heights = await main(page).locator('input, select, textarea, button, a').evaluateAll((els) => els.map((el) => ({ name: (el.textContent || el.getAttribute('id') || '').trim().slice(0, 25), h: Math.round(el.getBoundingClientRect().height) })))
    for (const b of heights) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    const sizes = await page.locator('input, select, textarea').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16)
    expect(await scan(page)).toEqual([])
  })

  test('a primary button stays readable while the mouse is over it (its hover colour keeps the contrast)', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'hover needs a mouse')
    await page.goto('/jobs/new')
    await save(page).hover()
    expect(await scan(page)).toEqual([])
  })

  test('while the price updates, the old one stays readable and the scan still passes', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await chooseWork(page)
    session.quoteDelayMs = 2500
    await main(page).getByLabel('Area (square feet)').fill('1300')
    await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('Updating…')
    expect(await scan(page)).toEqual([])
    await expect(main(page).getByRole('region', { name: 'Price' })).toContainText('₹3,250.00', { timeout: 8000 })
  })

  test('technician pay is never shown on the new-job form', async ({ page }) => {
    await page.goto('/jobs/new')
    await chooseWork(page)
    await main(page).getByRole('combobox', { name: 'Technician' }).selectOption('3')
    await expect(main(page)).not.toContainText(/Technician pay|You keep|150\\.00/)
  })
})

test.describe('the job page', () => {
  test('shows a seeded job in full, and fits every screen with the accessibility scan', async ({ page }) => {
    await page.goto('/jobs/13')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Monday, 1 February 2027' })).toBeVisible()
    await expect(main(page).getByText('Scheduled', { exact: true })).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Mehul Shah', exact: true })).toHaveAttribute('href', '/customers/2')
    await expect(main(page).getByText('Customer confirmed the visit')).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
    const heights = await main(page).locator('a, button').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44)
  })

  test('says "not found" for a missing job and for an address that is not a number', async ({ page, requests }) => {
    await page.goto('/jobs/9999')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Job not found' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    const before = requests.length
    await page.goto('/jobs/abc')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Job not found' })).toBeVisible()
    expect(requests.slice(before).filter((u) => /\/api\/jobs\/abc/.test(u))).toHaveLength(0)
  })

  test('shows hostile notes as plain text', async ({ page, session }) => {
    await page.goto('/jobs/new')
    await chooseMehul(page)
    await chooseWork(page)
    await main(page).getByLabel('Notes for the technician (optional)').fill('<img src=x onerror="window.__pwned=1">')
    await save(page).click()
    await expect(main(page)).toContainText('<img src=x onerror="window.__pwned=1">')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(main(page).locator('img')).toHaveCount(0)
    expect(session.jobPosts).toHaveLength(1)
  })
})

test.describe('who can use it', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can make a job, and never see technician pay on it', async ({ page }) => {
      await page.goto('/jobs/new')
      await chooseMehul(page)
      await chooseWork(page)
      await main(page).getByRole('combobox', { name: 'Technician' }).selectOption('3')
      await main(page).getByRole('button', { name: 'Tomorrow' }).click()
      await main(page).getByRole('button', { name: 'Schedule job' }).click()
      await expect(page).toHaveURL(/\/jobs\/\d+$/)
      await expect(main(page).getByText('Imran Khan')).toBeVisible()
      await expect(main(page).getByText('Technician pay for this job')).toHaveCount(0)
      await expect(page.locator('body')).not.toContainText(/150\\.00/)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered away from all of it, and the server would refuse anyway', async ({ page }) => {
      for (const path of ['/jobs', '/jobs/new', '/jobs/13']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/today$/)
      }
      expect(await page.evaluate(async () => (await fetch('/api/technicians')).status)).toBe(403)
    })
  })
})
