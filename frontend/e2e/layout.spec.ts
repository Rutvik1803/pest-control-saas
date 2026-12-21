import AxeBuilder from '@axe-core/playwright'

import { expect, test } from './fixtures'

const ROUTES = ['/', '/customers', '/jobs', '/money', '/more', '/no-such-page']
const TABLET_WIDTH = 768 // the layout switches from bottom tabs to a side menu here

test.describe('layout', () => {
  for (const route of ROUTES) {
    test(`${route}: nothing runs off the side of the screen`, async ({ page, requests }) => {
      void requests
      await page.goto(route)
      await expect(page.getByRole('main')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    })
  }

  test('phones get the bottom tabs, bigger screens get the side menu', async ({ page, requests }) => {
    void requests
    await page.goto('/')
    const width = page.viewportSize()!.width
    const bottom = page.locator('nav[aria-label="Main"].fixed')
    const side = page.locator('aside nav[aria-label="Main"]')
    if (width < TABLET_WIDTH) {
      await expect(bottom).toBeVisible()
      await expect(side).toBeHidden()
    } else {
      await expect(side).toBeVisible()
      await expect(bottom).toBeHidden()
    }
  })

  test('the bottom bar sits at the bottom and does not cover the content', async ({ page, requests }) => {
    void requests
    await page.goto('/')
    test.skip(page.viewportSize()!.width >= TABLET_WIDTH, 'phones only')
    const bar = await page.locator('nav[aria-label="Main"].fixed').boundingBox()
    const main = await page.getByRole('main').boundingBox()
    const view = page.viewportSize()!
    expect(Math.round(bar!.y + bar!.height)).toBe(view.height)
    // The last line of the page can scroll clear above the bar.
    const bottomPadding = await page.getByRole('main').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
    expect(bottomPadding).toBeGreaterThanOrEqual(bar!.height)
    expect(main).not.toBeNull()
  })

  test('every menu item and button is big enough for a thumb (44 px)', async ({ page, requests }) => {
    void requests
    await page.goto('/')
    const targets = page.locator('nav[aria-label="Main"] a, main button')
    const boxes = await targets.evaluateAll((els) =>
      els
        .filter((el) => (el as HTMLElement).offsetParent !== null) // only the ones that are showing
        .map((el) => {
          const r = el.getBoundingClientRect()
          return { name: (el.textContent ?? '').trim(), w: Math.round(r.width), h: Math.round(r.height) }
        }),
    )
    expect(boxes.length).toBeGreaterThanOrEqual(5)
    for (const box of boxes) {
      expect(box.h, `${box.name} is ${box.w}x${box.h}`).toBeGreaterThanOrEqual(44)
      expect(box.w, `${box.name} is ${box.w}x${box.h}`).toBeGreaterThanOrEqual(44)
    }
  })

  test('tapping the menu moves between pages and marks where you are', async ({ page, requests }) => {
    void requests
    await page.goto('/')
    const menu = page.locator(page.viewportSize()!.width < TABLET_WIDTH ? 'nav[aria-label="Main"].fixed' : 'aside nav[aria-label="Main"]')
    for (const [label, path] of [['Customers', '/customers'], ['Jobs', '/jobs'], ['Money', '/money'], ['More', '/more'], ['Home', '/']] as const) {
      await menu.getByRole('link', { name: label }).click()
      await expect(page).toHaveURL(new RegExp(`${path === '/' ? '/$' : path}$`))
      await expect(menu.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible()
    }
  })

  test('a keyboard user can skip straight to the content', async ({ page, requests }) => {
    void requests
    test.skip(page.viewportSize()!.width < TABLET_WIDTH && test.info().project.name !== 'phone', 'one phone is enough')
    await page.goto('/')
    await expect(page.getByRole('main')).toBeVisible() // wait for the page: it first checks who is signed in
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    await expect(skip).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
  })
})

test.describe('accessibility and privacy', () => {
  for (const route of ROUTES) {
    test(`${route}: no accessibility violations (WCAG 2.2 AA)`, async ({ page, requests }) => {
      void requests
      await page.goto(route)
      await expect(page.getByRole('main')).toBeVisible()
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([])
    })
  }

  test('the app only talks to its own address (no fonts, scripts or trackers from other sites)', async ({ page, requests }) => {
    await page.goto('/')
    await expect(page.getByRole('main')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const own = new URL(page.url()).origin
    const foreign = requests.filter((url) => !url.startsWith(own) && !url.startsWith('data:'))
    expect(foreign).toEqual([])
    expect(requests.length).toBeGreaterThan(3) // the app's own files did load, and every one was ours
  })
})
