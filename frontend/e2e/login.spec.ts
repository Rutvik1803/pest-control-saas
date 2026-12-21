import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const GOOD = { phone: '9876543210', password: 'correct horse battery' }
const USER = { id: 1, name: 'Asha', role: 'owner', business_id: 3 }

type Reply = { status: number; json: unknown; headers?: Record<string, string> } | 'network-down'

/** Replaces the fake sign-in answer for one test. Registered after the shared fake API, so it takes precedence. */
async function fakeLogin(page: Page, reply: (body: { phone: string; password: string }) => Reply) {
  const bodies: { phone: string; password: string }[] = []
  await page.route((url) => url.pathname === '/api/auth/login', async (route) => {
    const body = route.request().postDataJSON() as { phone: string; password: string }
    bodies.push(body)
    const r = reply(body)
    if (r === 'network-down') return route.abort('connectionrefused')
    return route.fulfill(r)
  })
  return bodies
}
const wrong: Reply = { status: 401, json: { detail: 'Invalid phone or password.' } }
const accept = (b: { phone: string; password: string }): Reply => (b.password === GOOD.password ? { status: 200, json: USER } : wrong)

async function signIn(page: Page, phone = GOOD.phone, password = GOOD.password) {
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test.describe('the sign-in screen', () => {
  test.beforeEach(async ({ page, requests }) => {
    void requests
    await page.goto('/login')
  })

  test('fits the screen, with big fields and buttons', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    const boxes = await page.locator('input, button').evaluateAll((els) =>
      els.map((el) => ({ name: el.getAttribute('aria-label') ?? el.id ?? el.textContent ?? '', h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) })),
    )
    expect(boxes.length).toBe(4) // phone, password, show/hide, sign in
    for (const b of boxes) expect(Math.min(b.h, b.w), JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })

  test('input text is 16 px or larger, so phones do not zoom in when it is tapped', async ({ page }) => {
    for (const label of ['Phone number', 'Password']) {
      const size = await page.getByLabel(label, { exact: true }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      expect(size, label).toBeGreaterThanOrEqual(16)
    }
  })

  test('has no accessibility violations: empty, with errors showing, and with the password revealed', async ({ page }) => {
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
    expect(await scan()).toEqual([])
    await page.getByRole('button', { name: 'Sign in' }).click() // empty form: validation messages appear
    await expect(page.getByText('Enter your phone number.')).toBeVisible()
    expect(await scan()).toEqual([])
    await page.getByRole('button', { name: 'Show password' }).click()
    expect(await scan()).toEqual([])
  })

  test('shows both messages when empty and sends nothing', async ({ page }) => {
    const bodies = await fakeLogin(page, accept)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Enter your phone number.')).toBeVisible()
    await expect(page.getByText('Enter your password.')).toBeVisible()
    expect(bodies).toHaveLength(0)
  })

  test('the keyboard can do everything: tab order, Enter to send, show and hide with Space', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'keyboard flow is the same on every size')
    const bodies = await fakeLogin(page, accept)
    await page.getByLabel('Phone number').focus()
    await page.keyboard.type(GOOD.phone)
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
    await page.keyboard.type(GOOD.password)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Show password' })).toBeFocused()
    await page.keyboard.press('Space')
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
    await page.getByLabel('Password', { exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/$/)
    expect(bodies).toEqual([GOOD])
  })

  test('signs in, goes home, and leaves nothing in browser storage', async ({ page }) => {
    const bodies = await fakeLogin(page, accept)
    const login = page.waitForRequest((r) => r.url().endsWith('/api/auth/login'))
    await signIn(page)
    const sent = await login
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    expect(bodies).toEqual([GOOD])
    expect(new URL(sent.url()).origin).toBe(new URL(page.url()).origin) // our own address, never another site
    expect(sent.method()).toBe('POST')
    expect(sent.headers()['content-type']).toContain('application/json')
    expect(page.url()).not.toContain(GOOD.password) // never in the address bar
    const stored = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }))
    expect(stored).toEqual({ local: {}, session: {}, cookie: '' }) // no tokens, no password, nothing for scripts to steal
  })

  test('a wrong password: generic message, phone kept, password cleared and focused', async ({ page }) => {
    await fakeLogin(page, accept)
    await signIn(page, GOOD.phone, 'wrong password')
    await expect(page.getByRole('alert')).toHaveText('Invalid phone or password.')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByLabel('Phone number')).toHaveValue(GOOD.phone)
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
    const violations = (await new AxeBuilder({ page }).withTags(['wcag2aa', 'wcag22aa']).analyze()).violations
    expect(violations.map((v) => v.id)).toEqual([]) // the red message is readable
  })

  test('too many attempts: a countdown, a locked button, then it works again', async ({ page }) => {
    await fakeLogin(page, () => ({ status: 429, json: { detail: 'x' }, headers: { 'retry-after': '2' } }))
    await signIn(page)
    await expect(page.getByRole('alert')).toContainText('Too many attempts. Please wait 2 seconds');
    await expect(page.getByRole('button', { name: /try again in/i })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled({ timeout: 6000 })
  })

  test('when the server cannot be reached, says so plainly', async ({ page }) => {
    await fakeLogin(page, () => 'network-down')
    await signIn(page)
    await expect(page.getByRole('alert')).toContainText("can't reach the server")
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  test('a server error shows a fixed sentence, never the details', async ({ page }) => {
    await fakeLogin(page, () => ({ status: 500, json: { detail: 'psycopg.OperationalError: password for app_user@10.0.0.5' } }))
    await signIn(page)
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Something went wrong on our side')
    await expect(alert).not.toContainText(/psycopg|app_user|10\.0/)
  })

  test('hostile text is shown as plain text and sent as typed', async ({ page }) => {
    const evil = '<img src=x onerror="window.__pwned=1">'
    const shortEvil = '"><img src=x>' // short enough to pass the phone length rule, so it really is sent
    const bodies = await fakeLogin(page, () => ({ status: 401, json: { detail: `Bad: ${evil} <b>bold</b>` } }))
    await signIn(page, shortEvil, `'; DROP TABLE users; -- ${evil}`)
    await expect(page.getByRole('alert')).toContainText('<b>bold</b>') // the tags are visible as characters
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await page.locator('main img').count()).toBe(0)
    expect(bodies[0]?.phone).toBe(shortEvil)
    expect(bodies[0]?.password).toBe(`'; DROP TABLE users; -- ${evil}`)
  })

  test('cannot be double-sent while waiting', async ({ page }) => {
    let calls = 0
    await page.route((url) => url.pathname === '/api/auth/login', async (route) => {
      calls += 1
      await new Promise((r) => setTimeout(r, 600))
      await route.fulfill({ status: 200, json: USER })
    })
    await page.getByLabel('Phone number').fill(GOOD.phone)
    await page.getByLabel('Password', { exact: true }).fill(GOOD.password)
    await page.getByLabel('Password', { exact: true }).press('Enter')
    await page.getByLabel('Password', { exact: true }).press('Enter').catch(() => undefined)
    await expect(page).toHaveURL(/\/$/)
    expect(calls).toBe(1)
  })
})
