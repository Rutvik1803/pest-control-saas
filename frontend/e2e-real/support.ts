import { expect, type Page } from '@playwright/test'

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

/** A phone number that is almost certainly new in the test database. */
export const freshPhone = () => `9${String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)}`
