import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'
import { DEVICE_KEYS, ENDPOINT, installPhone, PUBLIC_KEY, phoneState, type Phone } from './pretendPhone'

/**
 * The notifications card on the Account page, in a real browser at four sizes. The browser's own push features are replaced by a
 * pretend phone (a real subscribe would call Google's servers), and the server by a fake that records what it was sent.
 */
type Log = { subscribes: unknown[]; unsubscribes: string[]; tests: number; order: string[] }

async function fakePushServer(page: Page, options: { enabled?: boolean; saveStatus?: number; reached?: number } = {}): Promise<Log> {
  const log: Log = { subscribes: [], unsubscribes: [], tests: 0, order: [] }
  const enabled = options.enabled ?? true
  // Registered after the shared fake API, so these win for the addresses they match; anything else falls through to it.
  await page.context().route((url) => url.pathname.startsWith('/api/push/') || url.pathname === '/api/auth/logout', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/push/config') return route.fulfill({ json: { enabled, public_key: enabled ? PUBLIC_KEY : null } })
    if (path === '/api/push/subscriptions') {
      log.subscribes.push(route.request().postDataJSON())
      log.order.push('subscribe')
      return route.fulfill({ status: options.saveStatus ?? 201, json: options.saveStatus && options.saveStatus >= 400 ? { detail: 'That is not the address of a known push service.' } : { status: 'subscribed' } })
    }
    if (path === '/api/push/unsubscribe') {
      log.unsubscribes.push((route.request().postDataJSON() as { endpoint: string }).endpoint)
      log.order.push('unsubscribe')
      return route.fulfill({ status: 204 })
    }
    if (path === '/api/push/test') {
      log.tests += 1
      return route.fulfill({ json: { sent: options.reached ?? 1 } })
    }
    log.order.push('logout')
    return route.fallback()
  })
  return log
}

const card = (page: Page) => page.getByRole('region', { name: 'Notifications' })
/** The Account screen is loaded the first time it is opened, which can take a while on a busy machine: wait for it generously, once. */
async function openAccount(page: Page) {
  await page.goto('/account')
  await expect(card(page)).toBeVisible({ timeout: 30_000 })
}

test.describe('a technician turning notifications on and off', () => {
  test.use({ role: 'technician' })

  test('on, test, off: each tap does one thing and the screen always says which it is', async ({ page }) => {
    await installPhone(page)
    const log = await fakePushServer(page)
    await openAccount(page)
    await expect(card(page)).toContainText('when a new job is assigned to you')

    await card(page).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(page).getByText('Notifications are on for this phone.').first()).toBeVisible()
    expect(await phoneState(page)).toMatchObject({ askCalls: 1, subscribeCalls: 1 })
    expect(log.subscribes).toEqual([{ endpoint: ENDPOINT, keys: DEVICE_KEYS }])

    await card(page).getByRole('button', { name: 'Send a test notification' }).click()
    await expect(card(page).getByRole('status')).toContainText('Test sent. It should appear on this phone in a few seconds.')
    expect(log.tests).toBe(1)

    await card(page).getByRole('button', { name: 'Turn off' }).click()
    await expect(card(page).getByRole('button', { name: 'Turn on notifications' })).toBeVisible()
    expect(log.unsubscribes).toEqual([ENDPOINT])
    expect((await phoneState(page)).sub).toBeNull() // switched off in the browser too, not only on the server
  })

  test('a phone that already has it on opens showing "on"', async ({ page }) => {
    await installPhone(page, { existing: true, permission: 'granted' })
    await fakePushServer(page)
    await openAccount(page)
    await expect(card(page).getByRole('button', { name: 'Send a test notification' })).toBeVisible()
    await expect(card(page).getByRole('button', { name: 'Turn on notifications' })).toHaveCount(0)
  })

  test('saying no on the phone shows how to unblock it and sends nothing to the server', async ({ page }) => {
    await installPhone(page, { asked: 'denied' })
    const log = await fakePushServer(page)
    await openAccount(page)
    await card(page).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(page)).toContainText('Notifications are blocked for this app')
    expect(log.subscribes).toEqual([])
    expect((await phoneState(page)).subscribeCalls).toBe(0)
  })

  test("the server's refusal is shown in its own words and the phone is left off", async ({ page }) => {
    await installPhone(page, { permission: 'granted' })
    await fakePushServer(page, { saveStatus: 422 })
    await openAccount(page)
    await card(page).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(page).getByRole('alert')).toContainText('That is not the address of a known push service.')
    expect((await phoneState(page)).sub).toBeNull() // rolled back
  })

  test('signing out switches this phone off first, so the next person gets none of these messages', async ({ page }) => {
    await installPhone(page, { existing: true, permission: 'granted' })
    const log = await fakePushServer(page)
    await openAccount(page)
    await expect(card(page).getByRole('button', { name: 'Send a test notification' })).toBeVisible()
    await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login$/)
    expect(log.order).toEqual(['unsubscribe', 'logout']) // while still signed in; then the session ends
    expect((await phoneState(page)).sub).toBeNull()
  })

  test('signing out still works when the phone never answers', async ({ page }) => {
    await installPhone(page, { readyNever: true })
    const log = await fakePushServer(page)
    await openAccount(page)
    await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login$/, { timeout: 10_000 })
    expect(log.order).toEqual(['logout'])
  })
})

test.describe('who is told what', () => {
  test('the owner is told that messages for the office are coming later', async ({ page }) => {
    await installPhone(page)
    await fakePushServer(page)
    await openAccount(page)
    await expect(card(page)).toContainText('Messages for the office are coming later')
  })
})

test.describe('a phone that cannot, and why', () => {
  test.use({ role: 'technician' })

  const cases: [string, Phone, boolean, string][] = [
    ['a browser with no push support', { hasPush: false }, true, "This browser can't show notifications"],
    ['an iPhone not yet on the home screen', { hasPush: false, ios: true, standalone: false }, true, 'Tap Share, then Add to Home Screen'],
    ['an iPhone that is too old', { hasPush: false, ios: true, standalone: true }, true, 'iOS 16.4 or newer'],
    ['a phone that said no in its settings', { permission: 'denied' }, true, 'Notifications are blocked for this app'],
    ['a server with no push keys', {}, false, 'not switched on for this app yet'],
  ]
  for (const [label, phone, enabled, words] of cases) {
    test(`${label}: says so in words, fits the screen and passes the accessibility scan`, async ({ page }) => {
      await installPhone(page, phone)
      await fakePushServer(page, { enabled })
      await openAccount(page)
      await expect(card(page)).toContainText(words)
      await expect(card(page).getByRole('button')).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([])
    })
  }

  test('the card with a button, and with the "on" state, has big buttons, fits the screen and passes the scan', async ({ page }) => {
    await installPhone(page)
    await fakePushServer(page)
    await openAccount(page)
    const turnOn = card(page).getByRole('button', { name: 'Turn on notifications' })
    expect((await turnOn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await turnOn.click()
    for (const name of ['Send a test notification', 'Turn off']) {
      const button = card(page).getByRole('button', { name })
      await expect(button).toBeVisible()
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([])
  })

  test('text at 200% still fits (nothing runs off the side)', async ({ page }) => {
    await installPhone(page)
    await fakePushServer(page)
    await openAccount(page)
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    await expect(card(page).getByRole('button', { name: 'Turn on notifications' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
})
