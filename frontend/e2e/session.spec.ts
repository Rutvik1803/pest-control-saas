import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test, USERS } from './fixtures'
import { acceptGood, fakeLogin, signInViaForm } from './helpers'

const TABLET_WIDTH = 768
const isPhone = (page: Page) => page.viewportSize()!.width < TABLET_WIDTH
const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
const storage = (page: Page) => page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }))

/** Signs out the way a person would on this screen size: from the account page on phones, the side menu on bigger screens. */
async function signOut(page: Page) {
  if (isPhone(page)) {
    await page.goto('/account')
    await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
  } else {
    await page.goto('/')
    await page.locator('aside').getByRole('button', { name: 'Sign out' }).click()
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
}

test.describe('signed out', () => {
  test.use({ role: null })

  test('a private address shows the sign-in page, never the private content', async ({ page, requests }) => {
    void requests
    await page.goto('/customers')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Customers' })).toHaveCount(0)
    await expect(page.locator('nav[aria-label="Main"]')).toHaveCount(0) // no private menu either
  })

  test('after signing in, goes back to the page they were trying to reach', async ({ page, session }) => {
    await fakeLogin(page, session, (b) => acceptGood(b))
    await page.goto('/jobs')
    await signInViaForm(page)
    await expect(page).toHaveURL(/\/jobs$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
  })

  test('a technician who signs in lands on their day, not the office home', async ({ page, session }) => {
    await fakeLogin(page, session, (b) => acceptGood(b, USERS.technician))
    await page.goto('/login')
    await signInViaForm(page)
    await expect(page).toHaveURL(/\/today$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  })
})

test.describe('a technician', () => {
  test.use({ role: 'technician' })

  test('lands on their day, sees only Today and Account, and cannot open office screens', async ({ page, requests }) => {
    void requests
    await page.goto('/')
    await expect(page).toHaveURL(/\/today$/)
    const menu = page.locator(isPhone(page) ? 'nav[aria-label="Main"].fixed' : 'aside nav[aria-label="Main"]')
    await expect(menu.getByRole('link')).toHaveText(['Today', 'Account'])
    for (const office of ['/customers', '/jobs', '/money', '/more']) {
      await page.goto(office)
      await expect(page).toHaveURL(/\/today$/)
    }
  })

  test('Today and Account have no accessibility violations and fit the screen', async ({ page, requests }) => {
    void requests
    for (const path of ['/today', '/account']) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      expect(await scan(page), path).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    }
  })
})

test.describe('the office', () => {
  test('owner and staff are sent away from the technician screen', async ({ page, requests }) => {
    void requests
    await page.goto('/today')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  })

  test('the account page shows who is signed in and passes the accessibility scan', async ({ page, requests }) => {
    void requests
    await page.goto('/account')
    await expect(page.getByRole('main').getByText('Asha Patel')).toBeVisible()
    await expect(page.getByRole('main').getByText('Owner')).toBeVisible()
    expect(await scan(page)).toEqual([])
    const boxes = await page.getByRole('main').locator('a, button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent ?? '').trim(), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, b.name).toBeGreaterThanOrEqual(44)
  })

  test('on a phone, Account is reachable from More', async ({ page, requests }) => {
    void requests
    test.skip(!isPhone(page), 'phones only: bigger screens have it in the side menu')
    await page.goto('/more')
    await page.getByRole('main').getByRole('link', { name: /Account/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible()
  })

  test('signing out ends the session, and private pages are gone, even with the back button', async ({ page, session, requests }) => {
    void requests
    await page.goto('/customers')
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible()
    await signOut(page)
    expect(session.user).toBeNull() // the server was told
    await expect(page).toHaveURL(/\/login$/)
    expect((await storage(page))).toEqual({ local: {}, session: {}, cookie: '' })

    for (const path of ['/customers', '/account', '/']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    }
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await expect(page.locator('nav[aria-label="Main"]')).toHaveCount(0)
  })

  test('if the server cannot be told, the person stays signed in and is told', async ({ page, requests }) => {
    void requests
    test.skip(!isPhone(page), 'one size is enough for this')
    await page.goto('/account')
    await page.route((url) => url.pathname === '/api/auth/logout', (route) => route.abort('connectionrefused'))
    await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('alert')).toContainText("couldn't sign you out")
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible()
  })

  test('when the session ends elsewhere, coming back to the app asks to sign in again, with a notice', async ({ page, session, requests }) => {
    void requests
    await page.goto('/customers')
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible()
    session.user = null // expired, signed out on another phone, or the owner changed the password
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))) // what returning to the app does
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('status')).toHaveText('Your session ended. Please sign in again.')
    expect(await scan(page)).toEqual([])
    expect(await storage(page)).toEqual({ local: {}, session: {}, cookie: '' })
  })

  test('if the server cannot be reached when the app opens, says so and can try again', async ({ page, requests }) => {
    void requests
    let blocked = true
    await page.route((url) => url.pathname === '/api/auth/me', (route) => (blocked ? route.abort('connectionrefused') : route.fallback()))
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText("can't reach the server", { timeout: 15_000 })
    blocked = false
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  })
})

test.describe('change password', () => {
  type Change = { current_password: string; new_password: string }
  async function fakeChange(page: Page, reply: (b: Change) => { status: number; json: unknown }) {
    const seen: Change[] = []
    await page.route((url) => url.pathname === '/api/auth/change-password', (route) => {
      const body = route.request().postDataJSON() as Change
      seen.push(body)
      return route.fulfill(reply(body))
    })
    return seen
  }
  const fillForm = async (page: Page, current = 'my old password', next = 'a brand new password', again = next) => {
    await page.getByLabel('Current password', { exact: true }).fill(current)
    await page.getByLabel('New password', { exact: true }).fill(next)
    await page.getByLabel('Type the new password again').fill(again)
  }

  test('fits every screen, passes the accessibility scan, and has big fields', async ({ page, requests }) => {
    void requests
    await page.goto('/account/password')
    await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    const sizes = await page.getByRole('main').locator('input, button, a').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
    for (const h of sizes) expect(h).toBeGreaterThanOrEqual(44)
    const fontSizes = await page.locator('input').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
    for (const f of fontSizes) expect(f).toBeGreaterThanOrEqual(16)
  })

  test('changes the password, confirms it, and leaves no password on the page or in storage', async ({ page, requests }) => {
    void requests
    const seen = await fakeChange(page, () => ({ status: 200, json: { status: 'password changed' } }))
    await page.goto('/account/password')
    await fillForm(page)
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByRole('status')).toContainText('Your password was changed')
    expect(seen).toEqual([{ current_password: 'my old password', new_password: 'a brand new password' }])
    for (const label of ['Current password', 'New password', 'Type the new password again']) {
      await expect(page.getByLabel(label, { exact: true })).toHaveValue('')
    }
    expect(await storage(page)).toEqual({ local: {}, session: {}, cookie: '' })
    expect(await scan(page)).toEqual([])
  })

  test('a wrong current password and a refused new password are explained, accessibly', async ({ page, requests }) => {
    void requests
    await fakeChange(page, (b) =>
      b.current_password === 'my old password'
        ? { status: 422, json: { detail: 'That password is too common. Choose something harder to guess.' } }
        : { status: 400, json: { detail: 'The current password is incorrect.' } },
    )
    await page.goto('/account/password')
    await fillForm(page, 'not my password')
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByRole('alert')).toHaveText('The current password is incorrect.')
    await expect(page.getByLabel('Current password', { exact: true })).toBeFocused()
    expect(await scan(page)).toEqual([])

    await page.getByLabel('Current password', { exact: true }).fill('my old password')
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByRole('alert')).toContainText('too common')
    expect(await scan(page)).toEqual([])
  })

  test('checks mismatches in the browser and sends nothing', async ({ page, requests }) => {
    void requests
    const seen = await fakeChange(page, () => ({ status: 200, json: {} }))
    await page.goto('/account/password')
    await fillForm(page, 'my old password', 'a brand new password', 'something different')
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByText('The two new passwords do not match.')).toBeVisible()
    expect(seen).toHaveLength(0)
  })
})
