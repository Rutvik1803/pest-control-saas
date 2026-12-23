import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const offlineBar = (page: Page) => page.getByRole('status').filter({ hasText: 'You are offline.' })

test.describe('with no signal', () => {
  test('a bar says so as soon as the connection goes, on every screen, and goes away when it returns', async ({ page, context }) => {
    await page.goto('/customers')
    await expect(main(page)).toContainText('Mehul Shah')
    await expect(offlineBar(page)).toHaveCount(0)
    await context.setOffline(true)
    await expect(offlineBar(page)).toBeVisible()
    await expect(offlineBar(page)).toContainText('nothing can be saved or loaded until the signal is back')
    await main(page).getByRole('link', { name: 'Mehul Shah' }).first().click() // moving between screens keeps the bar
    await expect(offlineBar(page)).toBeVisible()
    await context.setOffline(false)
    await expect(offlineBar(page)).toHaveCount(0)
  })

  test('the bar is also on the sign-in page, before anyone is signed in', async ({ page, context, session }) => {
    session.user = null
    await page.goto('/login')
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    await context.setOffline(true)
    await expect(offlineBar(page)).toBeVisible()
    await context.setOffline(false)
    await expect(offlineBar(page)).toHaveCount(0)
  })

  test('a screen that needs the server says so at once, with Try again, instead of "Loading…" until the signal returns', async ({ page, session }) => {
    await page.goto('/customers')
    await expect(main(page)).toContainText('Mehul Shah')
    session.networkDown = true
    await page.goto('/jobs')
    await expect(main(page).getByRole('alert')).toContainText(/can't reach the server/i)
    await expect(main(page).getByRole('button', { name: 'Try again' })).toBeVisible()
    session.networkDown = false
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(main(page).getByRole('alert')).toHaveCount(0)
  })

  test('a save made with no signal FAILS and says so; it does not wait and fire by itself when the signal returns', async ({ page, context, session }) => {
    await page.goto('/more/business')
    await expect(page.getByLabel('Business name', { exact: true })).toHaveValue('Shah Pest Control')
    await page.getByLabel('Business name', { exact: true }).fill('Shah Pest Care')
    session.networkDown = true
    await context.setOffline(true)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(main(page).getByRole('alert')).toContainText(/can't reach the server/i)
    await expect(main(page).getByText(/^Saved\./)).toHaveCount(0)
    // The signal returns: nothing is sent behind the person's back.
    session.networkDown = false
    await context.setOffline(false)
    await page.waitForTimeout(1500)
    expect(session.businessPatches).toEqual([])
    await expect(page.getByLabel('Business name', { exact: true })).toHaveValue('Shah Pest Care') // what was typed is still there to try again
  })

  test('the bar fits the screen, has no accessibility problems and does not hide the page', async ({ page, context }) => {
    await page.goto('/customers')
    await expect(main(page)).toContainText('Mehul Shah') // (the screen's own code has to arrive before the signal goes: a screen not yet downloaded cannot open)
    await context.setOffline(true)
    await expect(offlineBar(page)).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
    await expect(main(page)).toContainText('Mehul Shah')
  })
})
