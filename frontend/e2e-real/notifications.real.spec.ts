import { expect, test, type Browser, type Page } from '@playwright/test'

import { installPhone, phoneState } from '../e2e/pretendPhone'

import { api, signIn } from './support'

/**
 * Notifications against the REAL backend and database (push switched on for this throwaway server). The browser's own push features
 * are pretended (a real subscribe would call Google's servers), but everything the page says to the server is real: the server's own
 * checks, what it stores, and what it writes to the activity log. Nothing here makes the server send a message to a real push service.
 */
const card = (page: Page) => page.getByRole('region', { name: 'Notifications' })

async function technician(browser: Browser, phone: Parameters<typeof installPhone>[1] = {}) {
  const context = await browser.newContext(test.info().project.use)
  const page = await context.newPage()
  await installPhone(page, phone)
  await signIn(page, 'T')
  await page.goto('/account')
  await expect(card(page)).toBeVisible({ timeout: 30_000 })
  return { context, page }
}

/** The activity lines about notifications, as the owner of that business reads them. */
async function activity(page: Page): Promise<string[]> {
  const rows = (await api(page, 'GET', '/audit?limit=200')).json as { action: string; user: { name: string } | null }[]
  return rows.filter((r) => r.action.startsWith('push_')).map((r) => r.action)
}

test.describe('notifications with the real server', () => {
  test.setTimeout(120_000)

  test('the server says it can send, and a technician turns a phone on and off; each is written to the activity log', async ({ browser, page }) => {
    const { context, page: tech } = await technician(browser)
    await expect(card(tech)).toContainText('when a new job is assigned to you')
    await card(tech).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(tech).getByRole('button', { name: 'Send a test notification' })).toBeVisible()
    expect((await phoneState(tech)).subscribeCalls).toBe(1)

    await signIn(page, 'B')
    expect(await activity(page)).toContain('push_enabled') // the real server accepted and recorded it

    await card(tech).getByRole('button', { name: 'Turn off' }).click()
    await expect(card(tech).getByRole('button', { name: 'Turn on notifications' })).toBeVisible()
    expect(await activity(page)).toContain('push_disabled')
    await context.close()
  })

  test("the real server's refusal of an address that is not a push service is shown in its own words, and the phone is left off", async ({ browser }) => {
    const { context, page } = await technician(browser, { endpoint: 'https://evil.example/fcm.googleapis.com/send/abc' })
    await card(page).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(page).getByRole('alert')).toContainText('That is not the address of a known push service.')
    expect((await phoneState(page)).sub).toBeNull() // rolled back, so the screen and the server agree
    await context.close()
  })

  test('signing out switches the phone off first, while still signed in, so it is on record before the session ends', async ({ browser, page }) => {
    const { context, page: tech } = await technician(browser)
    await card(tech).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(tech).getByRole('button', { name: 'Turn off' })).toBeVisible()
    await signIn(page, 'B')
    const before = (await activity(page)).filter((a) => a === 'push_disabled').length
    await tech.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
    await expect(tech).toHaveURL(/\/login$/)
    expect((await activity(page)).filter((a) => a === 'push_disabled').length).toBe(before + 1) // the real server was told, with the session still alive
    expect((await phoneState(tech)).sub).toBeNull()
    await context.close()
  })

  test('another business cannot see this business\'s devices: the outsider\'s activity log has no such lines', async ({ browser, page }) => {
    const { context, page: tech } = await technician(browser)
    await card(tech).getByRole('button', { name: 'Turn on notifications' }).click()
    await expect(card(tech).getByRole('button', { name: 'Turn off' })).toBeVisible()
    await signIn(page, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP') // the other business's own owner
    expect(await activity(page)).toEqual([])
    await context.close()
  })
})
