import { expect, type Page } from '@playwright/test'

/** Where the app under test is (normally http://localhost:5173). */
export const BASE = `http://localhost:${process.env['E2E_PORT'] ?? 5173}`

export const acct = (name: string) => ({ phone: process.env[`REAL_${name}_PHONE`]!, password: process.env[`REAL_${name}_PASSWORD`]! })

export type Reply = { status: number; json: any } // eslint-disable-line @typescript-eslint/no-explicit-any

/** Calls the real API from inside the page, exactly as the app does (same address, the session cookie, the Origin header). */
export async function api(page: Page, method: string, path: string, body?: unknown): Promise<Reply> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api${path}`, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
      const json = await response.json().catch(() => null)
      return { status: response.status, json }
    },
    { method, path, body },
  )
}

/** Signs in and waits until the server has answered, so the next step never races the login request. */
export async function signIn(page: Page, who: string) {
  const { phone, password } = acct(who)
  await page.goto('/login')
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await answered
  await page.waitForURL((url) => url.pathname !== '/login')
}

/** A call that must work: fails the test with the server's own answer if it does not. */
export async function made(reply: Promise<Reply>, expected: number): Promise<Reply['json']> {
  const r = await reply
  expect(r.status, `setup call failed: ${JSON.stringify(r.json)}`).toBe(expected)
  return r.json
}

let phoneCounter = 0
/**
 * A phone number that is new in the test database, and never repeats within a run: six digits from the clock plus a
 * counter. (An earlier version added a random number, which could in rare cases give two customers the same number.)
 */
export const freshPhone = () => `9${String(Date.now()).slice(-6)}${String(++phoneCounter % 1000).padStart(3, '0')}`

/** The technician (a separate browser profile, as on their own phone) marks a job done. */
export async function completeAsTechnician(browser: import('@playwright/test').Browser, jobId: number) {
  const context = await browser.newContext()
  const page = await context.newPage()
  const { phone, password } = acct('T')
  await page.goto(`${BASE}/login`)
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  await made(api(page, 'POST', `/my/jobs/${jobId}/complete`, {}), 200)
  await context.close()
}

/** "2028-01-10" the way the screen writes it: "10 Jan 2028". */
export const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** Signs in with any phone and password (for a person the test has just added), in the page given. */
export async function signInWith(page: Page, phone: string, password: string): Promise<number> {
  await page.goto('/login')
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await page.getByRole('button', { name: 'Sign in' }).click()
  const status = (await answered).status()
  if (status === 200) await page.waitForURL((url) => url.pathname !== '/login')
  return status
}
