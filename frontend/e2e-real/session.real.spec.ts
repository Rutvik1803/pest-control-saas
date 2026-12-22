import { expect, test, type Page } from '@playwright/test'

const URL = `http://localhost:${process.env['E2E_PORT'] ?? 5173}`
const acct = (name: string) => ({ phone: process.env[`REAL_${name}_PHONE`]!, password: process.env[`REAL_${name}_PASSWORD`]! })
const meStatus = (page: Page) => page.evaluate(async () => (await fetch('/api/auth/me')).status)
const status = (page: Page, path: string) => page.evaluate(async (p) => (await fetch(p)).status, path)

/** Signs in and waits until the server has answered, so the next step never races the login request. */
async function signIn(page: Page, phone: string, password: string, { expectSuccess = true } = {}) {
  await page.goto('/login')
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await answered
  if (expectSuccess) await page.waitForURL((url) => url.pathname !== '/login')
}

test('signing out kills the session on the server: even a copied cookie stops working', async ({ page, context }) => {
  const B = acct('B')
  await signIn(page, B.phone, B.password)
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  const copied = (await context.cookies()).find((c) => c.name === 'session')!
  expect(copied).toBeDefined()
  expect(await meStatus(page)).toBe(200)

  // Sign out the way a person does (the side menu on wide screens, the Account page on phones).
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await page.locator('aside').getByRole('button', { name: 'Sign out' }).click()
  } else {
    await page.goto('/account')
    await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  expect((await context.cookies()).some((c) => c.name === 'session' && c.value !== '')).toBe(false) // the browser cleared it

  // A thief who copied the cookie before logout tries it afterwards: the SERVER no longer knows it.
  await context.addCookies([copied])
  expect(await meStatus(page)).toBe(401)
  await context.clearCookies()

  await page.goto('/customers')
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible() // private pages need a new sign-in
})

test('a technician is steered to their day, and the SERVER refuses office data whatever the screen does', async ({ page }) => {
  const T = acct('T')
  await signIn(page, T.phone, T.password)
  await expect(page).toHaveURL(/\/today$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await page.goto('/customers')
  await expect(page).toHaveURL(/\/today$/) // steered away by the app

  // The app hiding things is convenience. The real protection: the server says no, even to a hand-made request.
  expect(await status(page, '/api/customers')).toBe(403)
  expect(await status(page, '/api/payouts/summary')).toBe(403)
  expect(await status(page, '/api/services')).toBe(403)
  expect(await status(page, '/api/audit')).toBe(403)
})

test('the owner can reach office data, and the account page shows who is signed in', async ({ page }) => {
  const B = acct('B')
  await signIn(page, B.phone, B.password)
  expect(await status(page, '/api/customers')).toBe(200)
  await page.goto('/account')
  await expect(page.getByRole('main').getByText('Browser Test Owner')).toBeVisible()
  await expect(page.getByRole('main').getByText('Owner', { exact: true })).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click().catch(() => undefined)
})

test.describe('changing the password for real', () => {
  const who = () => (test.info().project.name === 'phone' ? 'C_PHONE' : 'C_DESKTOP')

  async function openChangeForm(page: Page) {
    await page.goto('/account/password')
    await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible()
  }
  const fill = async (page: Page, current: string, next: string) => {
    await page.getByLabel('Current password', { exact: true }).fill(current)
    await page.getByLabel('New password', { exact: true }).fill(next)
    await page.getByLabel('Type the new password again').fill(next)
    await page.getByRole('button', { name: 'Change password' }).click()
  }

  test('a wrong current password is refused with a plain message', async ({ page }) => {
    const C = acct(who())
    await signIn(page, C.phone, C.password)
    await openChangeForm(page)
    await fill(page, 'this is not my password', 'a perfectly fine new password')
    await expect(page.getByRole('alert')).toHaveText('The current password is incorrect.')
    await expect(page.getByLabel('Current password', { exact: true })).toBeFocused()
  })

  test('a password containing the phone number is refused by the server, with its reason shown', async ({ page }) => {
    const C = acct(who())
    await signIn(page, C.phone, C.password)
    await openChangeForm(page)
    await fill(page, C.password, `x${C.phone}x-and-more`)
    const alert = page.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).not.toHaveText('The current password is incorrect.')
    expect((await alert.textContent())!.length).toBeGreaterThan(10)
    await expect(page.getByLabel('New password', { exact: true })).toHaveValue('') // the refused password is not left on screen
  })

  test('changes it: this device stays signed in, another device is signed out, and the old password stops working', async ({ page, browser }) => {
    const C = acct(who())
    const NEW = `brand-new-${Date.now()}-pw`

    // "Another phone": a separate browser profile, signed in as the same person.
    const other = await browser.newContext()
    const otherPage = await other.newPage()
    await otherPage.goto(`${URL}/login`)
    await otherPage.getByLabel('Phone number').fill(C.phone)
    await otherPage.getByLabel('Password', { exact: true }).fill(C.password)
    await otherPage.getByRole('button', { name: 'Sign in' }).click()
    await expect(otherPage.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    expect(await meStatus(otherPage)).toBe(200)

    // This device changes the password.
    await signIn(page, C.phone, C.password)
    await openChangeForm(page)
    await fill(page, C.password, NEW)
    await expect(page.getByRole('status')).toContainText('Your password was changed')
    expect(await meStatus(page)).toBe(200) // this device carries on
    expect(await meStatus(otherPage)).toBe(401) // the other one was signed out by the server

    // Coming back to the app on the other phone asks to sign in again, with a notice.
    await otherPage.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    await expect(otherPage.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    await expect(otherPage.getByRole('status')).toHaveText('Your session ended. Please sign in again.')
    await other.close()

    // The old password is dead; the new one works.
    await page.context().clearCookies()
    await signIn(page, C.phone, C.password, { expectSuccess: false })
    await expect(page.getByRole('alert')).toHaveText('Invalid phone or password.')
    await page.getByLabel('Password', { exact: true }).fill(NEW)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  })
})
