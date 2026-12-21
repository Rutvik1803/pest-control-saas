import { expect, test, type Page } from '@playwright/test'

const B = { phone: process.env['REAL_B_PHONE']!, password: process.env['REAL_B_PASSWORD']! }
const GENERIC = 'Invalid phone or password.'

async function signIn(page: Page, phone: string, password: string) {
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/login')
})

test('a real sign-in: lands on Home, and the session is an HttpOnly cookie scripts cannot read', async ({ page, context }) => {
  await signIn(page, B.phone, B.password)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()

  const session = (await context.cookies()).find((c) => c.name === 'session')
  expect(session, 'the server set a session cookie').toBeDefined()
  expect(session!.httpOnly).toBe(true)
  expect(session!.sameSite).toBe('Lax')
  expect(session!.path).toBe('/')

  const visible = await page.evaluate(() => ({ cookie: document.cookie, local: { ...localStorage }, session: { ...sessionStorage } }))
  expect(visible).toEqual({ cookie: '', local: {}, session: {} }) // a script on the page sees nothing

  // The cookie really is the login: the server now knows who we are, and stops knowing after it is removed.
  const me = await page.evaluate(async () => (await fetch('/api/auth/me')).status)
  expect(me).toBe(200)
  await context.clearCookies()
  expect(await page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401)
})

test('a wrong password and an unknown phone number say exactly the same thing', async ({ page }) => {
  await signIn(page, B.phone, 'definitely not the password')
  await expect(page.getByRole('alert')).toHaveText(GENERIC)
  const wrongPassword = await page.getByRole('alert').textContent()

  await signIn(page, '5550000000', 'definitely not the password')
  await expect(page.getByRole('alert')).toHaveText(GENERIC)
  expect(await page.getByRole('alert').textContent()).toBe(wrongPassword)
  await expect(page).toHaveURL(/\/login$/)
})

test('one wrong guess does not lock anybody out', async ({ page }) => {
  await signIn(page, B.phone, 'wrong once')
  await expect(page.getByRole('alert')).toHaveText(GENERIC)
  await signIn(page, B.phone, B.password)
  await expect(page).toHaveURL(/\/$/)
})

test('after five wrong passwords the account is locked, and even the right password gets the same plain message', async ({ page, context }) => {
  // Each browser size locks its own account, so neither run tests an account the other already locked.
  const key = test.info().project.name === 'phone' ? 'A_PHONE' : 'A_DESKTOP'
  const A = { phone: process.env[`REAL_${key}_PHONE`]!, password: process.env[`REAL_${key}_PASSWORD`]! }
  for (let attempt = 1; attempt <= 5; attempt++) {
    await signIn(page, A.phone, `wrong guess ${attempt}`)
    await expect(page.getByRole('alert')).toHaveText(GENERIC)
  }
  await signIn(page, A.phone, A.password) // correct, but the account is locked for 15 minutes
  await expect(page.getByRole('alert')).toHaveText(GENERIC) // the screen cannot tell: nothing is revealed
  await expect(page).toHaveURL(/\/login$/)
  expect((await context.cookies()).some((c) => c.name === 'session')).toBe(false) // no session was created

  // Somebody else in the same business is not affected by A's lockout.
  await signIn(page, B.phone, B.password)
  await expect(page).toHaveURL(/\/$/)
})
