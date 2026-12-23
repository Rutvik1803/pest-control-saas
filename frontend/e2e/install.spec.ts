import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const main = (page: Page) => page.getByRole('main')

/** What a browser does when it decides the app can be installed: it fires this event, carrying a way to ask the person. */
const offerInstall = (page: Page) =>
  page.evaluate(() => {
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => void ((window as unknown as { __asked: number }).__asked = ((window as unknown as { __asked?: number }).__asked ?? 0) + 1),
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    })
    window.dispatchEvent(offer)
    return offer.defaultPrevented
  })

test.describe('putting the app on the home screen', () => {
  test('the More page offers it only when the browser has made its offer, and the button asks the browser\'s own question', async ({ page }) => {
    await page.goto('/more')
    await expect(main(page).getByRole('heading', { name: 'Put the app on your phone' })).toHaveCount(0) // nothing to offer yet
    expect(await offerInstall(page)).toBe(true) // the browser's own small bar is held back
    await expect(main(page).getByRole('heading', { name: 'Put the app on your phone' })).toBeVisible()
    await main(page).getByRole('button', { name: 'Install the app' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __asked?: number }).__asked)).toBe(1)
    await expect(main(page).getByRole('heading', { name: 'Put the app on your phone' })).toHaveCount(0) // an offer can be used once
  })

  test('the card fits the screen, has a big button and passes the accessibility scan', async ({ page }) => {
    await page.goto('/more')
    await offerInstall(page)
    const button = main(page).getByRole('button', { name: 'Install the app' })
    await expect(button).toBeVisible()
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => v.id)).toEqual([])
  })

  test('it is not shown to a technician, who has no More page', async ({ page, session }) => {
    session.user = { id: 3, name: 'Imran Khan', role: 'technician', business_id: 3 }
    await page.goto('/more')
    await expect(page).toHaveURL(/\/today$/)
  })
})
