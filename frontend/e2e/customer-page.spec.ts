import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { customer, expect, test } from './fixtures'

const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const MEHUL = 2 // the sample customer with history

test.describe('opening a customer', () => {
  test('from the list, by tapping anywhere on the card, but the call link still calls', async ({ page }) => {
    await page.goto('/customers')
    const card = main(page).getByRole('listitem').filter({ hasText: 'Mehul Shah' })
    // The call link sits above the card-wide tap area, so a tap on the number is a call, not navigation.
    const hit = await card.getByRole('link', { name: /^Call/ }).evaluate((el) => {
      const r = el.getBoundingClientRect()
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a')?.getAttribute('href')
    })
    expect(hit).toBe('tel:9876500002')
    await card.click({ position: { x: 8, y: 8 } }) // blank corner of the card
    await expect(page).toHaveURL(new RegExp(`/customers/${MEHUL}$`))
    await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
  })

  test('shows the details (including the private notes), the history, and ways to edit and go back', async ({ page }) => {
    await page.goto(`/customers/${MEHUL}`)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
    await expect(main(page).getByRole('link', { name: 'Call Mehul Shah on 9876500002' })).toHaveAttribute('href', 'tel:9876500002')
    await expect(main(page).getByText('Satellite', { exact: true })).toBeVisible()
    await expect(main(page).getByText('PRIVATE NOTE: pays late')).toBeVisible() // the office sees notes here, never in the list
    await expect(main(page).getByRole('link', { name: 'Edit' })).toHaveAttribute('href', `/customers/${MEHUL}/edit`)

    const warranties = main(page).getByRole('region', { name: 'Warranties' })
    await expect(warranties.getByRole('listitem')).toHaveCount(2)
    await expect(warranties).toContainText('Ends 10 Jan 2028 · 385 days left')
    await expect(warranties).toContainText('Ending soon')

    const visits = main(page).getByRole('region', { name: 'Visits' }).getByRole('listitem')
    await expect(visits).toHaveCount(3)
    await expect(visits.first()).toContainText('Not scheduled yet') // a quote with no date comes first
    await expect(visits.nth(1)).toContainText('1 Feb 2027')
    await expect(visits.nth(1)).toContainText('₹1,23,456.00')
    await expect(visits.nth(1)).toContainText('Customer confirmed')
    await main(page).getByRole('link', { name: 'Customers' }).click()
    await expect(page).toHaveURL(/\/customers$/)
  })

  test('fits the screen, has big tap targets, and passes the accessibility scan', async ({ page }) => {
    await page.goto(`/customers/${MEHUL}`)
    await expect(main(page).getByRole('region', { name: 'Visits' }).getByRole('listitem')).toHaveCount(3)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const boxes = await main(page).locator('a, button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    expect(await scan(page)).toEqual([])
  })

  test('a very long name, address and area wrap instead of running off the screen (the page title too)', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.customers = [customer(MEHUL, { name: long, area: long, address: long, notes: long })]
    await page.goto(`/customers/${MEHUL}`)
    await expect(main(page).getByRole('heading', { level: 1 })).toContainText('Averyvery')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await page.goto(`/customers/${MEHUL}/edit`)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Edit customer' })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('a customer with no history says so', async ({ page, session }) => {
    session.warranties = []
    session.jobs = []
    await page.goto(`/customers/${MEHUL}`)
    await expect(page.getByText(/No warranties yet/)).toBeVisible()
    await expect(page.getByText(/No visits yet/)).toBeVisible()
    expect(await scan(page)).toEqual([])
  })

  test('if the history cannot load, the details stay and only that part says so, with a fixed sentence', async ({ page, session }) => {
    session.historyStatus = 500
    await page.goto(`/customers/${MEHUL}`)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
    const alerts = main(page).getByRole('alert')
    await expect(alerts).toHaveCount(2)
    await expect(alerts.first()).toContainText('Something went wrong on our side')
    await expect(main(page)).not.toContainText(/secret|pg_hba/)
    expect(await scan(page)).toEqual([])
    session.historyStatus = 200
    await main(page).getByRole('region', { name: 'Warranties' }).getByRole('button', { name: 'Try again' }).click()
    await expect(main(page).getByRole('region', { name: 'Warranties' }).getByRole('listitem')).toHaveCount(2)
  })

  test('a missing customer, and an address that is not a number, both say "not found" (the second never reaches the server)', async ({ page, requests }) => {
    await page.goto('/customers/999')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customer not found' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    const before = requests.length
    await page.goto('/customers/abc')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customer not found' })).toBeVisible()
    await page.goto('/customers/1e5/edit')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customer not found' })).toBeVisible()
    expect(requests.slice(before).filter((u) => /\/api\/customers\/(abc|1e5)/.test(u))).toHaveLength(0)
  })

  test('hostile details are shown as plain text', async ({ page, session }) => {
    session.customers = [customer(5, { name: '<img src=x onerror="window.__pwned=1">', notes: '<script>window.__pwned=2</script>', address: '<b>bold</b>\nsecond line', phone: 'javascript:alert(1)' })]
    await page.goto('/customers/5')
    await expect(main(page).getByRole('heading', { level: 1 })).toContainText('<img src=x onerror="window.__pwned=1">')
    await expect(main(page)).toContainText('<script>window.__pwned=2</script>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(main(page).locator('img')).toHaveCount(0)
    await expect(main(page).getByRole('link', { name: /^Call/ })).toHaveCount(0)
  })
})

test.describe('WhatsApp messages', () => {
  test('stopping and allowing them again is one tap, with a clear message each time', async ({ page, session }) => {
    await page.goto(`/customers/${MEHUL}`)
    await main(page).getByRole('button', { name: 'Stop WhatsApp messages' }).click()
    await expect(main(page).getByRole('status')).toContainText('now off for this customer. Anything waiting for them was skipped')
    await expect(main(page).getByText('This customer said STOP, so no WhatsApp messages are sent to them.')).toBeVisible()
    expect(session.customerPatches).toEqual([{ whatsapp_opt_out: true }])
    expect(await scan(page)).toEqual([])
    await main(page).getByRole('link', { name: 'Customers' }).click()
    await expect(main(page).getByRole('listitem').filter({ hasText: 'Mehul Shah' })).toContainText('No WhatsApp') // the list is up to date

    await page.goBack()
    await main(page).getByRole('button', { name: 'Allow WhatsApp messages again' }).click()
    await expect(main(page).getByRole('status')).toContainText('on again for this customer')
    expect(session.customerPatches.at(-1)).toEqual({ whatsapp_opt_out: false })
  })
})

test.describe('editing', () => {
  const field = (page: Page, name: string) => main(page).getByLabel(name, { exact: true })

  test('Save is off until something changes, and the page fits every screen and passes the accessibility scan', async ({ page }) => {
    await page.goto(`/customers/${MEHUL}/edit`)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Edit customer' })).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    await expect(field(page, 'Area')).toHaveValue('Satellite')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const sizes = await main(page).locator('input, textarea, button, a').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
    for (const h of sizes) expect(h).toBeGreaterThanOrEqual(44)
    expect(await scan(page)).toEqual([])
  })

  test('sends only what changed, returns with a one-time "Saved." and the list shows it', async ({ page, session }) => {
    await page.goto(`/customers/${MEHUL}/edit`)
    await field(page, 'Area').fill('Bopal')
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(new RegExp(`/customers/${MEHUL}$`))
    await expect(main(page).getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
    expect(session.customerPatches).toEqual([{ area: 'Bopal' }])
    await expect(main(page).getByText('Bopal', { exact: true })).toBeVisible()
    await page.reload()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible() // wait for the page: "absent" proves nothing before it has drawn
    await expect(main(page).getByText('Saved.')).toHaveCount(0) // one time only
    await page.goto('/customers')
    await expect(main(page).getByRole('listitem').filter({ hasText: 'Mehul Shah' })).toContainText('Bopal')
  })

  test('emptying a field clears it', async ({ page, session }) => {
    await page.goto(`/customers/${MEHUL}/edit`)
    await field(page, 'Private notes').fill('')
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(new RegExp(`/customers/${MEHUL}$`))
    expect(session.customerPatches).toEqual([{ notes: null }])
    await expect(main(page).getByText('PRIVATE NOTE: pays late')).toHaveCount(0)
  })

  test('a phone number that belongs to someone else triggers the warning, and can be saved anyway', async ({ page, session }) => {
    await page.goto(`/customers/${MEHUL}/edit`)
    await field(page, 'Phone number').fill('9876500001') // Asha Patel's
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(main(page).getByRole('alert')).toContainText('There is already a customer with this phone number: Asha Patel (Bopal)')
    expect(session.customerPatches).toHaveLength(0)
    expect(await scan(page)).toEqual([])
    await main(page).getByRole('button', { name: 'Save anyway' }).click()
    await expect(page).toHaveURL(new RegExp(`/customers/${MEHUL}$`))
    expect(session.customerPatches).toEqual([{ phone: '9876500001' }])
  })

  test('shows a reason only the server knows under the right field, and keeps what was typed', async ({ page }) => {
    await page.goto(`/customers/${MEHUL}/edit`)
    await field(page, 'Phone number').fill('1111111111')
    await field(page, 'Area').fill('Thaltej')
    await main(page).getByRole('button', { name: 'Save changes' }).click()
    await expect(main(page).getByText('That number cannot be used.')).toBeVisible()
    await expect(field(page, 'Area')).toHaveValue('Thaltej')
    expect(await scan(page)).toEqual([])
  })

  test('a customer whose data was erased is shown as such, with nothing to edit', async ({ page, session }) => {
    session.customers = [customer(8, { name: 'Erased customer #8', phone: '' })]
    await page.goto('/customers/8')
    await expect(main(page).getByRole('note')).toContainText('erased at their request')
    await expect(main(page).getByRole('link', { name: 'Edit' })).toHaveCount(0)
    await expect(main(page).getByRole('button', { name: /WhatsApp/ })).toHaveCount(0)
    expect(await scan(page)).toEqual([])
    await page.goto('/customers/8/edit')
    await expect(main(page).getByRole('note')).toContainText('It cannot be edited')
    await expect(main(page).getByLabel('Phone number')).toHaveCount(0)
    expect(await scan(page)).toEqual([])
  })

  test('the keyboard can do everything: Tab to a field, type, Enter to save', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto(`/customers/${MEHUL}/edit`)
    await field(page, 'Area').focus()
    await page.keyboard.press('End')
    await page.keyboard.type('2')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/customers/${MEHUL}$`))
    expect(session.customerPatches).toEqual([{ area: 'Satellite2' }])
  })
})

test.describe('who can use it', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can open and edit a customer', async ({ page }) => {
      await page.goto(`/customers/${MEHUL}/edit`)
      await expect(main(page).getByRole('heading', { level: 1, name: 'Edit customer' })).toBeVisible()
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered away from every customer page, and the server would refuse anyway', async ({ page }) => {
      for (const path of [`/customers/${MEHUL}`, `/customers/${MEHUL}/edit`]) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/today$/)
      }
      expect(await page.evaluate(async () => (await fetch('/api/customers/2')).status)).toBe(403)
    })
  })
})
