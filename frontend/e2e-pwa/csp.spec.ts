import type { Page } from '@playwright/test'

import { expect, test } from '../e2e/fixtures'

/**
 * The Content-Security-Policy recommended in docs/deployment.md. The built app is opened WITH this policy on its pages and used
 * across many screens: any blocked script, style, image, font, connection or worker is a violation and fails the test, so the
 * documented policy is known to work (it is not just a recommendation).
 */
export const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'", // React sets a few style="" attributes (for example a menu's column count); no inline <style> or <script> is allowed
  "img-src 'self' blob: data:", // blob: for a photo being shown from the phone's own memory
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** Puts the policy on every page the browser loads, as a real server would, and collects whatever it blocks. */
async function underPolicy(page: Page) {
  await page.addInitScript(() => {
    ;(window as unknown as { __blocked: string[] }).__blocked = []
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { __blocked: string[] }).__blocked.push(`${event.violatedDirective}: ${event.blockedURI || event.sample || 'inline'}`))
  })
  await page.context().route((url) => !url.pathname.startsWith('/api/'), async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': POLICY } })
  })
}
const blocked = (page: Page) => page.evaluate(() => (window as unknown as { __blocked: string[] }).__blocked)

test.describe('under the recommended Content-Security-Policy', () => {
  test('the app starts, works across many screens, and nothing is blocked', async ({ page }) => {
    await underPolicy(page)
    const consoleProblems: string[] = []
    page.on('console', (m) => m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text()) && consoleProblems.push(m.text()))
    for (const path of ['/', '/customers', '/customers/2', '/jobs', '/jobs/11', '/money', '/more', '/more/team', '/more/activity', '/more/business', '/more/warranties', '/quote', '/prices', '/account', '/no-such-page']) {
      await page.goto(path)
      await expect(page.getByRole('main').locator('h1').first()).toBeVisible()
      expect(await blocked(page), `${path}: blocked by the policy`).toEqual([])
    }
    expect(consoleProblems).toEqual([])
  })

  test('the service worker still installs and the app still opens with no signal', async ({ page, context, session }) => {
    await underPolicy(page)
    await page.goto('/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
    await context.setOffline(true)
    session.networkDown = true
    await page.goto('/customers')
    await expect(page.locator('#root')).not.toBeEmpty()
    expect(await blocked(page)).toEqual([])
  })

  test('forms, downloads and a changed screen work too (typing, saving, the download link)', async ({ page, session }) => {
    await underPolicy(page)
    await page.goto('/more/business')
    await page.getByLabel('Business name', { exact: true }).fill('Shah Pest Care')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText(/^Saved\./)).toBeVisible()
    expect(session.businessPatches).toEqual([{ name: 'Shah Pest Care' }])
    await page.goto('/customers/2')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download their data' }).click()])
    expect(download.suggestedFilename()).toBe('customer-2-data.json')
    expect(await blocked(page)).toEqual([])
  })

  test('the policy really is on the page (so the test above would have noticed a violation)', async ({ page }) => {
    await underPolicy(page)
    const response = await page.goto('/')
    expect(response!.headers()['content-security-policy']).toBe(POLICY)
    // An inline script is refused by the policy, proving violations are being collected.
    await page.evaluate(() => {
      const script = document.createElement('script')
      script.textContent = 'window.__inlineRan = true'
      document.head.appendChild(script)
    })
    expect(await page.evaluate(() => (window as unknown as { __inlineRan?: boolean }).__inlineRan)).toBeUndefined()
    expect((await blocked(page)).some((b) => b.startsWith('script-src'))).toBe(true)
  })
})
