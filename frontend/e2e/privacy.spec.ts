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
const privacy = (page: Page) => main(page).getByRole('region', { name: 'Their personal data' })

test.describe('a customer\'s personal data', () => {
  test('is on the customer page, for the owner', async ({ page }) => {
    await page.goto('/customers/2')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
    await expect(privacy(page)).toBeVisible()
    await expect(privacy(page).getByRole('button', { name: 'Download their data' })).toBeVisible()
    await expect(privacy(page).getByRole('button', { name: 'Erase their personal data' })).toBeVisible()
  })

  test('"Download their data" gives a file with the plain name and the server\'s data, and says what it holds', async ({ page, session }) => {
    await page.goto('/customers/2')
    const [download] = await Promise.all([page.waitForEvent('download'), privacy(page).getByRole('button', { name: 'Download their data' }).click()])
    expect(download.suggestedFilename()).toBe('customer-2-data.json')
    const stream = await download.createReadStream()
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(chunk as Buffer)
    const file = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    expect(file.customer).toMatchObject({ id: 2, name: 'Mehul Shah', phone: '9876500002' })
    expect(Object.keys(file).sort()).toEqual(['customer', 'exported_at', 'invoices', 'jobs', 'photos', 'reminders'])
    await expect(main(page).getByText(/Downloaded customer-2-data\.json\. It holds Mehul Shah/)).toBeVisible()
    expect(session.exports).toEqual([2])
    expect(page.url()).not.toContain('blob:')
  })

  test('a failed download says why in one sentence and gives no file', async ({ page, session }) => {
    session.exportStatus = 500
    await page.goto('/customers/2')
    await privacy(page).getByRole('button', { name: 'Download their data' }).click()
    await expect(privacy(page).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    await expect(main(page).getByText(/^Downloaded/)).toHaveCount(0)
  })

  test('erasing asks first, says exactly what will happen, needs the word ERASE, then the customer shows as erased everywhere', async ({ page, session }) => {
    await page.goto('/customers/2')
    await privacy(page).getByRole('button', { name: 'Erase their personal data' }).click()
    const group = main(page).getByRole('group', { name: 'Confirm erasing Mehul Shah' })
    await expect(group).toContainText('Erase Mehul Shah’s personal data for good?')
    await expect(group).toContainText('The name becomes “Erased customer #2”')
    await expect(group).toContainText('It cannot be undone.')
    const erase = group.getByRole('button', { name: 'Erase for good' })
    await expect(erase).toBeDisabled()
    await group.getByLabel('Type ERASE to confirm', { exact: true }).fill('erase')
    await expect(erase).toBeDisabled()
    await group.getByLabel('Type ERASE to confirm', { exact: true }).fill('ERASE')
    await expect(erase).toBeEnabled()
    await erase.click()
    await expect(main(page).getByText('Erased for good. 2 jobs cleared, 1 photo deleted.')).toBeVisible()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Erased customer #2' })).toBeVisible()
    await expect(main(page).getByText(/personal details were erased at their request/)).toBeVisible()
    await expect(privacy(page)).toHaveCount(0)
    expect(session.erasures).toEqual([2])
    await main(page).getByRole('link', { name: 'Customers' }).first().click() // the list reads again: the old name is nowhere
    await expect(main(page)).not.toContainText('Mehul Shah')
    await expect(main(page)).toContainText('Erased customer #2')
  })

  test('"Not now" changes nothing, and typed text is forgotten', async ({ page, session }) => {
    await page.goto('/customers/2')
    await privacy(page).getByRole('button', { name: 'Erase their personal data' }).click()
    await main(page).getByLabel('Type ERASE to confirm', { exact: true }).fill('ERASE')
    await main(page).getByRole('button', { name: 'Not now' }).click()
    await expect(main(page).getByRole('group', { name: /Confirm erasing/ })).toHaveCount(0)
    expect(session.erasures).toEqual([])
    await privacy(page).getByRole('button', { name: 'Erase their personal data' }).click()
    await expect(main(page).getByLabel('Type ERASE to confirm', { exact: true })).toHaveValue('')
  })

  test('a failed erase says why, erases nothing and keeps the question open', async ({ page, session }) => {
    session.eraseStatus = 500
    await page.goto('/customers/2')
    await privacy(page).getByRole('button', { name: 'Erase their personal data' }).click()
    await main(page).getByLabel('Type ERASE to confirm', { exact: true }).fill('ERASE')
    await main(page).getByRole('button', { name: 'Erase for good' }).click()
    await expect(main(page).getByRole('group', { name: /Confirm erasing/ }).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    expect(session.erasures).toEqual([])
    await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
  })

  test('an already erased customer is not offered either', async ({ page, session }) => {
    session.customers = session.customers.map((c) => (c.id === 2 ? { ...c, name: 'Erased customer #2', phone: '', address: null, area: null, notes: null, whatsapp_opt_out: true } : c))
    await page.goto('/customers/2')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Erased customer #2' })).toBeVisible()
    await expect(privacy(page)).toHaveCount(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan, closed and open, with a very long name', async ({ page, session }) => {
    const long = 'Verylongunbrokenwordwithoutanyspacesthatwouldpushthepageoffthescreen'.repeat(2)
    session.customers = session.customers.map((c) => (c.id === 2 ? { ...c, name: long } : c))
    await page.goto('/customers/2')
    await expect(privacy(page)).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
    await privacy(page).getByRole('button', { name: 'Erase their personal data' }).click()
    await expect(main(page).getByRole('group', { name: /Confirm erasing/ })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
    const boxes = await privacy(page).locator('button, input').evaluateAll((els) => els.map((el) => ({ name: (el.textContent || el.id || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })))
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })

  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('never see it, and the server refuses both calls anyway', async ({ page }) => {
      await page.goto('/customers/2')
      await expect(main(page).getByRole('heading', { level: 1, name: 'Mehul Shah' })).toBeVisible()
      await expect(privacy(page)).toHaveCount(0)
      expect(await page.evaluate(async () => (await fetch('/api/customers/2/export')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/customers/2/erase', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"confirm":"ERASE"}' })).status)).toBe(403)
    })
  })
})
