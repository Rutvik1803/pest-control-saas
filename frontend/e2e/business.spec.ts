import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const box = (page: Page, name: string) => main(page).getByLabel(name, { exact: true })
const save = (page: Page) => main(page).getByRole('button', { name: 'Save changes' })

test.describe('business details', () => {
  test('is reached from More, and shows every saved detail', async ({ page }) => {
    await page.goto('/more')
    await main(page).getByRole('link', { name: /^Business details/ }).click()
    await expect(page).toHaveURL(/\/more\/business$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Business details' })).toBeVisible()
    await expect(box(page, 'Business name')).toHaveValue('Shah Pest Control')
    await expect(box(page, 'Business phone number')).toHaveValue('9876543210')
    await expect(box(page, 'Business address')).toHaveValue('12 Shyamal Society, Satellite')
    await expect(box(page, 'UPI id')).toHaveValue('shahpest@okaxis')
    await expect(box(page, 'Warranty terms')).toHaveValue('The warranty covers the treated area only.')
    await expect(save(page)).toBeDisabled()
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]:visible')).toHaveText('More') // the More tab stays lit
  })

  test('saves only what changed, says so, and the page shows what is now saved', async ({ page, session }) => {
    await page.goto('/more/business')
    await box(page, 'Business phone number').fill('90000 00001')
    await box(page, 'UPI id').fill('')
    await save(page).click()
    await expect(main(page).getByText(/Saved\. Bills and service reports show these details whenever they are opened/)).toBeVisible()
    expect(session.businessPatches).toEqual([{ phone: '9000000001', upi_id: null }])
    await expect(box(page, 'Business phone number')).toHaveValue('9000000001')
    await expect(box(page, 'UPI id')).toHaveValue('')
    await expect(save(page)).toBeDisabled()
    await page.reload() // what was saved is what comes back
    await expect(box(page, 'Business phone number')).toHaveValue('9000000001')
    await expect(box(page, 'Business name')).toHaveValue('Shah Pest Control')
  })

  test('the notice goes away as soon as something is changed again', async ({ page }) => {
    await page.goto('/more/business')
    await box(page, 'Business name').fill('Shah Pest Care')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    await box(page, 'Business phone number').fill('9000000009')
    await expect(main(page).getByText(/^Saved\./)).toHaveCount(0)
  })

  test('says what is wrong, in words, all at once, and sends nothing', async ({ page, session }) => {
    await page.goto('/more/business')
    await box(page, 'Business name').fill('   ')
    await box(page, 'Business phone number').fill('12')
    await box(page, 'UPI id').fill('nobank')
    await box(page, 'Business address').fill('a'.repeat(301))
    await save(page).click()
    await expect(main(page).getByText('Enter the business name.')).toBeVisible()
    await expect(main(page).getByText(/Enter a phone number with 5 to 15 digits/)).toBeVisible()
    await expect(main(page).getByText('A UPI id looks like name@bank.')).toBeVisible()
    await expect(main(page).getByText('Use at most 300 characters.')).toBeVisible()
    expect(session.businessPatches).toEqual([])
    expect(await scan(page)).toEqual([])
  })

  test('counts the characters of the address and the terms', async ({ page }) => {
    await page.goto('/more/business')
    await expect(main(page).getByText('29 of 300 characters')).toBeVisible()
    await box(page, 'Business address').fill('abc')
    await expect(main(page).getByText('3 of 300 characters')).toBeVisible()
    await expect(main(page).getByText(/42 of 1000 characters/)).toBeVisible()
  })

  test('a server failure on loading shows one plain sentence (never the server\'s own words) and Try again works', async ({ page, session }) => {
    session.businessStatus = 500
    await page.goto('/more/business')
    await expect(main(page).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    session.businessStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(box(page, 'Business name')).toHaveValue('Shah Pest Control')
  })

  test('a failed save keeps everything typed, says why in one sentence, and does not claim it saved', async ({ page, session }) => {
    await page.goto('/more/business')
    await box(page, 'Business name').fill('Shah Pest Care')
    session.businessStatus = 500
    await save(page).click()
    await expect(main(page).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    await expect(main(page).getByText(/^Saved\./)).toHaveCount(0)
    await expect(box(page, 'Business name')).toHaveValue('Shah Pest Care')
  })

  test('details that are not set show empty boxes, and filling one in sends just that', async ({ page, session }) => {
    session.business = { name: 'Shah Pest Control', phone: null, address: null, upi_id: null, warranty_terms: null }
    await page.goto('/more/business')
    await expect(box(page, 'Business phone number')).toHaveValue('')
    await box(page, 'Warranty terms').fill('Two years on drilling treatments.')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect(session.businessPatches).toEqual([{ warranty_terms: 'Two years on drilling treatments.' }])
  })

  test('hostile and very long text is kept as plain text and stays inside the screen', async ({ page, session }) => {
    const long = 'Verylongunbrokenwordwithoutanyspacesthatwouldpushthepageoffthescreen'.repeat(4)
    session.business = { ...session.business, name: '<img src=x onerror=window.__pwned=1>', address: long, warranty_terms: `<script>window.__pwned=1</script>${long}` }
    await page.goto('/more/business')
    await expect(box(page, 'Business name')).toHaveValue('<img src=x onerror=window.__pwned=1>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await page.locator('main img').count()).toBe(0)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })

  test('fits the screen, has big tap targets and passes the accessibility scan: loading, filled, with problems, after saving', async ({ page, session }) => {
    const bigEnough = async () => {
      const boxes = await main(page).locator('a, button, input, textarea').evaluateAll((els) =>
        els.map((el) => ({ name: (el.getAttribute('aria-label') || el.id || el.textContent || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
      )
      for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
    session.businessDelayMs = 2000
    await page.goto('/more/business')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.businessDelayMs = 0
    await expect(box(page, 'Business name')).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
    await bigEnough()
    await box(page, 'Business name').fill('')
    await box(page, 'UPI id').fill('bad')
    await save(page).click()
    await expect(main(page).getByText('Enter the business name.')).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await box(page, 'Business name').fill('Shah Pest Care')
    await box(page, 'UPI id').fill('shahpest@okaxis')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('the keyboard can do everything: Tab to a box, type, press Enter to save', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/business')
    await box(page, 'Business name').focus()
    await page.keyboard.type(' Ltd')
    await page.keyboard.press('Enter')
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect(session.businessPatches).toEqual([{ name: 'Shah Pest Control Ltd' }])
  })
})

test.describe('who can use it', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can read every detail, cannot change any, and the server refuses a change anyway', async ({ page }) => {
      await page.goto('/more/business')
      await expect(box(page, 'Business name')).toHaveValue('Shah Pest Control')
      for (const name of ['Business name', 'Business phone number', 'Business address', 'UPI id', 'Warranty terms']) await expect(box(page, name)).toHaveAttribute('readonly', '')
      await expect(main(page).getByText(/Only the owner can change these/)).toBeVisible()
      await expect(save(page)).toHaveCount(0)
      const status = await page.evaluate(async () => (await fetch('/api/business', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x' }) })).status)
      expect(status).toBe(403)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the call', async ({ page }) => {
      await page.goto('/more/business')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/business')).status)).toBe(403)
    })
  })
  test.describe('nobody signed in', () => {
    test.use({ role: null })
    test('is sent to sign in', async ({ page }) => {
      await page.goto('/more/business')
      await expect(page).toHaveURL(/\/login/)
    })
  })
})
