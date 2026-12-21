import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { customer, expect, test } from './fixtures'

const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const rows = (page: Page) => page.getByRole('main').getByRole('list').getByRole('listitem')
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search customers' })

test.describe('the customer list', () => {
  test('shows customers with call links, places, and the WhatsApp mark, and never the private notes', async ({ page }) => {
    await page.goto('/customers')
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible()
    await expect(rows(page)).toHaveCount(3)
    await expect(page.getByRole('link', { name: 'Call Asha Patel on 9876500001' })).toHaveAttribute('href', 'tel:9876500001')
    await expect(rows(page).filter({ hasText: 'Mehul Shah' })).toContainText('Satellite · 12, Shyamal Society')
    await expect(rows(page).filter({ hasText: 'Ravi Desai' })).toContainText('No WhatsApp')
    await expect(page.getByRole('link', { name: 'Call Ravi Desai on +919876500003' })).toHaveAttribute('href', 'tel:+919876500003')
    expect(await page.locator('body').innerText()).not.toMatch(/PRIVATE NOTE/)
    await expect(page.getByRole('main').getByRole('link', { name: /add customer/i })).toHaveAttribute('href', '/customers/new')
  })

  test('fits the screen, has big tap targets, and passes the accessibility scan', async ({ page }) => {
    await page.goto('/customers')
    await expect(rows(page)).toHaveCount(3)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    // A customer's name is a link whose tap area is the whole card, so measure the card; everything else measures itself.
    const boxes = await page.getByRole('main').locator('li, a:not(li a[href^="/customers/"]), button, input').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('type') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) })),
    )
    expect(boxes.length).toBeGreaterThanOrEqual(8)
    for (const b of boxes) expect(Math.min(b.h, b.w), JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    const size = await search(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    expect(size).toBeGreaterThanOrEqual(16) // a phone will not zoom in when the box is tapped
    expect(await scan(page)).toEqual([])
  })

  test('searching finds by name, area and the last digits of a phone, asking the server once after typing stops', async ({ page, session }) => {
    await page.goto('/customers')
    await expect(rows(page)).toHaveCount(3)
    session.customerSearches.length = 0
    await search(page).pressSequentially('mehul', { delay: 40 })
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText('Mehul Shah')
    expect(session.customerSearches).toEqual(['mehul']) // five keystrokes, one request
    await expect(page).toHaveURL(/\?q=mehul$/)

    await search(page).fill('bopal')
    await expect(rows(page).first()).toContainText('Asha Patel')
    await search(page).fill('0003')
    await expect(rows(page).first()).toContainText('Ravi Desai')
  })

  test('while a search is loading, the old results stay fully readable and it says it is searching', async ({ page, session }) => {
    await page.goto('/customers')
    await expect(rows(page)).toHaveCount(3)
    session.customersDelayMs = 2500
    await search(page).fill('mehul')
    await expect(page.getByText('Searching…')).toBeVisible()
    expect(await scan(page)).toEqual([]) // no faded text: the contrast rules hold while searching too
    await expect(rows(page)).toHaveCount(1, { timeout: 8000 })
    await expect(page.getByText('Searching…')).toHaveCount(0)
  })

  test('says nothing matched, offers everyone again, and the clear button empties the box', async ({ page }) => {
    await page.goto('/customers')
    await search(page).fill('zzzz')
    await expect(page.getByText(/No customers match/)).toContainText('“zzzz”')
    expect(await scan(page)).toEqual([])
    await page.getByRole('button', { name: 'Show all customers' }).click()
    await expect(rows(page)).toHaveCount(3)
    await expect(search(page)).toHaveValue('')
    await search(page).fill('mehul')
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(search(page)).toHaveValue('')
    await expect(rows(page)).toHaveCount(3)
  })

  test('sends odd search text to the server as typed (the server treats % and _ as plain characters)', async ({ page, session }) => {
    await page.goto('/customers')
    await expect(rows(page)).toHaveCount(3)
    await search(page).fill(`100% _x' OR 1=1 --`)
    await expect(page.getByText(/No customers match/)).toBeVisible()
    expect(session.customerSearches.at(-1)).toBe(`100% _x' OR 1=1 --`)
  })

  test('starts from a search in the address, so a refresh keeps it', async ({ page }) => {
    await page.goto('/customers?q=satellite')
    await expect(search(page)).toHaveValue('satellite')
    await expect(rows(page)).toHaveCount(1)
    await page.reload()
    await expect(search(page)).toHaveValue('satellite')
    await expect(rows(page)).toHaveCount(1)
  })

  test('long lists load 50 at a time with a Show more button', async ({ page, session }) => {
    session.customers = Array.from({ length: 55 }, (_, i) => customer(i + 1))
    await page.goto('/customers')
    await expect(rows(page)).toHaveCount(50)
    await page.getByRole('button', { name: 'Show more' }).click()
    await expect(rows(page)).toHaveCount(55)
    await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('a very long name, area and address wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.customers = [customer(1, { name: long, area: long, address: long })]
    await page.goto('/customers')
    await expect(rows(page)).toHaveCount(1)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('the first time, invites adding a customer', async ({ page, session }) => {
    session.customers = []
    await page.goto('/customers')
    await expect(page.getByText(/No customers yet/)).toBeVisible()
    expect(await scan(page)).toEqual([])
    await page.getByRole('main').getByRole('link', { name: /add customer/i }).last().click()
    await expect(page).toHaveURL(/\/customers\/new$/)
  })

  test('a server error shows a fixed sentence, never the details, and can be retried', async ({ page, session }) => {
    session.customersStatus = 500
    await page.goto('/customers')
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Something went wrong on our side')
    await expect(alert).not.toContainText(/secret|pg_hba/)
    expect(await scan(page)).toEqual([])
    session.customersStatus = 200
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(rows(page)).toHaveCount(3)
  })

  test('hostile names and phones are shown as plain text, and no call link is made from them', async ({ page, session }) => {
    session.customers = [customer(1, { name: '<img src=x onerror="window.__pwned=1">', phone: 'javascript:alert(1)', address: '<script>window.__pwned=2</script>' })]
    await page.goto('/customers')
    await expect(rows(page).first()).toContainText('<img src=x onerror="window.__pwned=1">')
    await expect(rows(page).first()).toContainText('<script>window.__pwned=2</script>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(rows(page).first().getByRole('link', { name: /^Call/ })).toHaveCount(0)
    await expect(page.locator('main img')).toHaveCount(0)
  })
})

test.describe('adding a customer', () => {
  const fill = async (page: Page, name = 'Kiran Joshi', phone = '98765 12345') => {
    await page.getByLabel('Name', { exact: true }).fill(name)
    await page.getByLabel('Phone number').fill(phone)
  }
  const saveButton = (page: Page) => page.getByRole('button', { name: 'Save customer' })

  test('fits every screen, has big fields, 16 px text, and passes the accessibility scan', async ({ page }) => {
    await page.goto('/customers/new')
    await expect(page.getByRole('heading', { level: 1, name: 'Add customer' })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const boxes = await page.getByRole('main').locator('input:not([type=checkbox]), textarea, button, a, label:has(input[type=checkbox])').evaluateAll((els) =>
      els.map((el) => ({ name: (el.id || el.textContent || '').trim().slice(0, 25), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    const sizes = await page.locator('input, textarea').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16)
    expect(await scan(page)).toEqual([])
  })

  test('saves, returns to the list with a notice, and the new customer is there', async ({ page, session }) => {
    await page.goto('/customers/new')
    await fill(page)
    await page.getByLabel('Area').fill('Thaltej')
    await page.getByLabel('Private notes').fill('Prefers mornings')
    await saveButton(page).click()
    await expect(page).toHaveURL(/\/customers$/)
    await expect(page.getByRole('status').filter({ hasText: 'Added Kiran Joshi.' })).toBeVisible()
    await expect(rows(page).filter({ hasText: 'Kiran Joshi' })).toContainText('Thaltej')
    expect(session.customerPosts).toEqual([{ name: 'Kiran Joshi', phone: '9876512345', area: 'Thaltej', address: '', notes: 'Prefers mornings', whatsapp_opt_out: false }])
    expect(await scan(page)).toEqual([])
    await page.reload() // the notice is one-time
    await expect(rows(page).filter({ hasText: 'Kiran Joshi' })).toBeVisible() // wait for the page: "absent" proves nothing before it has drawn
    await expect(page.getByText('Added Kiran Joshi.')).toHaveCount(0)
  })

  test('asks for the missing pieces, accessibly, and sends nothing', async ({ page, session }) => {
    await page.goto('/customers/new')
    await saveButton(page).click()
    await expect(page.getByText("Enter the customer's name.")).toBeVisible()
    await expect(page.getByText(/Enter a phone number with 5 to 15 digits/)).toBeVisible()
    expect(session.customerPosts).toHaveLength(0)
    expect(await scan(page)).toEqual([])
  })

  test('shows a reason that only the server knows, under the right field', async ({ page }) => {
    await page.goto('/customers/new')
    await fill(page, 'Kiran Joshi', '1111111111')
    await saveButton(page).click()
    await expect(page.getByText('That number cannot be used.')).toBeVisible()
    await expect(page.getByLabel('Phone number')).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Kiran Joshi') // nothing typed is lost
    expect(await scan(page)).toEqual([])
  })

  test('warns before adding the same phone number twice, and can add anyway', async ({ page, session }) => {
    await page.goto('/customers/new')
    await fill(page, 'Someone Else', '9876500001') // Asha Patel's number
    await saveButton(page).click()
    await expect(page.getByRole('alert')).toContainText('There is already a customer with this phone number: Asha Patel (Bopal). Is this a different person?')
    expect(session.customerPosts).toHaveLength(0)
    expect(await scan(page)).toEqual([])
    await page.getByRole('button', { name: 'Add anyway' }).click()
    await expect(page).toHaveURL(/\/customers$/)
    expect(session.customerPosts).toHaveLength(1)
  })

  test('the keyboard can do everything: Tab through the fields and press Enter to save', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/customers/new')
    await page.getByLabel('Name', { exact: true }).focus()
    await page.keyboard.type('Kiran Joshi')
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Phone number')).toBeFocused()
    await page.keyboard.type('9876512345')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/customers$/)
    expect(session.customerPosts).toHaveLength(1)
  })

  test('hostile text is saved and shown as plain text', async ({ page, session }) => {
    await page.goto('/customers/new')
    await fill(page, '<img src=x onerror="window.__pwned=1">', '9876512345')
    await saveButton(page).click()
    await expect(rows(page).filter({ hasText: '<img src=x' })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(session.customerPosts[0]).toMatchObject({ name: '<img src=x onerror="window.__pwned=1">' })
  })

  test('the checkbox records that a customer does not want WhatsApp messages', async ({ page, session }) => {
    await page.goto('/customers/new')
    await fill(page)
    await page.getByRole('checkbox', { name: /does not want WhatsApp messages/i }).check()
    await saveButton(page).click()
    await expect(page).toHaveURL(/\/customers$/)
    expect(session.customerPosts[0]).toMatchObject({ whatsapp_opt_out: true })
    await expect(rows(page).filter({ hasText: 'Kiran Joshi' })).toContainText('No WhatsApp')
  })
})

test.describe('who can use it', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can see and add customers', async ({ page }) => {
      await page.goto('/customers/new')
      await expect(page.getByRole('heading', { level: 1, name: 'Add customer' })).toBeVisible()
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered away, and the server would refuse anyway', async ({ page }) => {
      await page.goto('/customers/new')
      await expect(page).toHaveURL(/\/today$/)
      await page.goto('/customers')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/customers')).status)).toBe(403)
    })
  })
})
