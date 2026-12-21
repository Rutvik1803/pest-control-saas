import type { Page } from '@playwright/test'

import type { FakeSession, User } from './fixtures'

export const GOOD = { phone: '9876543210', password: 'correct horse battery' }
export const OWNER_USER: User = { id: 1, name: 'Asha Patel', role: 'owner', business_id: 3 }

export type Reply = { status: number; json: unknown; headers?: Record<string, string> } | 'network-down'
export type LoginBody = { phone: string; password: string }

/**
 * Replaces the fake sign-in answer for one test (registered after the shared fake API, so it takes precedence).
 * A 200 answer also makes the fake server believe the returned user is signed in.
 */
export async function fakeLogin(page: Page, session: FakeSession, reply: (body: LoginBody) => Reply) {
  const bodies: LoginBody[] = []
  await page.route((url) => url.pathname === '/api/auth/login', async (route) => {
    const body = route.request().postDataJSON() as LoginBody
    bodies.push(body)
    const r = reply(body)
    if (r === 'network-down') return route.abort('connectionrefused')
    if (r.status === 200) session.user = r.json as User
    return route.fulfill(r)
  })
  return bodies
}

export const wrongPassword: Reply = { status: 401, json: { detail: 'Invalid phone or password.' } }
export const acceptGood = (b: LoginBody, user: User = OWNER_USER): Reply => (b.password === GOOD.password ? { status: 200, json: user } : wrongPassword)

export async function signInViaForm(page: Page, phone = GOOD.phone, password = GOOD.password) {
  await page.getByLabel('Phone number').fill(phone)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
