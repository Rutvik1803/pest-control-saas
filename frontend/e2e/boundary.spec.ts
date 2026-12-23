import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const main = (page: Page) => page.getByRole('main')

test.describe('a screen that cannot be downloaded', () => {
  test('is a message with a button inside the frame, the menu still works, and other screens open normally', async ({ page }) => {
    await page.goto('/more')
    await expect(main(page).getByRole('heading', { level: 1, name: 'More' })).toBeVisible()
    // The piece for the Team screen cannot be fetched (no signal at that moment, or an old version's file that is gone).
    await page.route('**/features/team/TeamPage.tsx*', (route) => route.abort('failed'))
    await main(page).getByRole('link', { name: /^Team/ }).click()
    const alert = main(page).getByRole('alert')
    await expect(alert).toContainText('This screen could not be loaded. Check your connection, then reload the app.')
    await expect(alert).not.toContainText('TeamPage') // the browser's own words are not shown
    await expect(alert.getByRole('button', { name: 'Reload the app' })).toBeVisible()
    // The frame around it is still there and working.
    await expect(page.locator('nav[aria-label="Main"] a:visible').first()).toBeVisible()
    await page.locator('nav[aria-label="Main"] a:visible', { hasText: 'Customers' }).click()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible()
    await expect(main(page).getByRole('alert')).toHaveCount(0)
  })

  test('the message has no accessibility problems and fits the screen', async ({ page }) => {
    await page.goto('/more')
    await page.route('**/features/team/TeamPage.tsx*', (route) => route.abort('failed'))
    await main(page).getByRole('link', { name: /^Team/ }).click()
    await expect(main(page).getByRole('alert')).toBeVisible()
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    expect((await main(page).getByRole('button', { name: 'Reload the app' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  })

  test('opening a screen the first time shows a short "Opening…" and then the screen', async ({ page }) => {
    await page.goto('/more')
    await page.route('**/features/team/TeamPage.tsx*', async (route) => {
      await new Promise((r) => setTimeout(r, 600))
      await route.continue()
    })
    await main(page).getByRole('link', { name: /^Team/ }).click()
    await expect(main(page).getByText('Opening…')).toBeVisible()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Team' })).toBeVisible()
    await expect(main(page).getByText('Opening…')).toHaveCount(0)
  })
})
