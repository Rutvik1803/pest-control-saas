import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

const main = (page: Page) => page.getByRole('main')
const OWNER_ROUTES = [
  '/', '/customers', '/customers/new', '/customers/2', '/customers/2/edit', '/jobs', '/jobs/new', '/jobs/11', '/jobs/11/edit', '/money', '/money/payouts',
  '/money/payouts/technicians/3', '/more', '/more/reminders', '/more/reminders/settings', '/more/warranties', '/more/business', '/more/team', '/more/team/new',
  '/more/team/3', '/more/activity', '/prices', '/prices/new', '/prices/1/edit', '/quote', '/account', '/account/password', '/no-such-page',
]
/** Everything axe knows how to check: the WCAG 2.2 AA rules and the stricter best-practice ones (headings in order, landmarks, one main...). */
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()).violations.map((v) => `${v.id}: ${v.help} (${v.nodes[0]?.target.join(' ')})`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
async function open(page: Page, path: string) {
  await page.goto(path)
  await expect(main(page).locator('h1').first()).toBeVisible()
  await page.waitForTimeout(150)
}

test.describe('every screen, with every rule', () => {
  test('passes the strict accessibility scan, fits the width, has one heading and its own title', async ({ page }) => {
    test.setTimeout(240_000)
    const titles = new Map<string, string>()
    for (const path of OWNER_ROUTES) {
      await open(page, path)
      expect(await scan(page), path).toEqual([])
      expect(await noSideways(page), `${path} sideways`).toBeLessThanOrEqual(0)
      expect(await page.locator('h1').count(), `${path} has exactly one main heading`).toBe(1)
      expect(await page.locator('main').count(), `${path} has one main area`).toBe(1)
      const title = await page.title()
      expect(title, `${path} title`).toMatch(/ · Pest Control$/)
      if (path !== '/jobs/11/edit') expect(titles.get(title), `${path} shares its title with ${titles.get(title)}`).toBeUndefined()
      titles.set(title, path)
    }
  })

  test('also at 320 pixels wide, the narrowest width the rules ask for: nothing is cut off and nothing scrolls sideways', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'one run is enough: the width is set here')
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 320, height: 640 })
    for (const path of OWNER_ROUTES) {
      await open(page, path)
      expect(await noSideways(page), `${path} at 320`).toBeLessThanOrEqual(0)
      expect(await scan(page), `${path} at 320`).toEqual([])
    }
  })

  test('with the text made twice as big (as people with weak sight set it), nothing scrolls sideways and the scan stays clean', async ({ page }) => {
    test.skip(test.info().project.name !== 'phone', 'the phone is where big text matters most')
    test.setTimeout(240_000)
    for (const path of ['/', '/customers', '/customers/new', '/customers/2', '/jobs', '/jobs/new', '/jobs/11', '/money', '/more', '/more/team', '/more/team/3', '/more/warranties', '/more/reminders', '/more/reminders/settings', '/more/business', '/more/activity', '/prices', '/quote']) {
      await page.goto(path)
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
      await expect(main(page).locator('h1').first()).toBeVisible()
      expect(await noSideways(page), `${path} at 200% text`).toBeLessThanOrEqual(0)
      expect(await scan(page), `${path} at 200% text`).toEqual([])
    }
  })

  test('a technician\'s screens too', async ({ page, session }) => {
    session.user = { id: 3, name: 'Imran Khan', role: 'technician', business_id: 3 }
    await open(page, '/today')
    expect(await scan(page)).toEqual([])
    expect(await page.title()).toBe('Today · Pest Control')
    await open(page, '/no-such-page')
    await expect(main(page).getByRole('link', { name: 'Go to your visits' })).toHaveAttribute('href', '/today')
    expect(await scan(page)).toEqual([])
  })

  test('the sign-in page, signed out', async ({ page, session }) => {
    session.user = null
    await page.goto('/login')
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await page.title()).toMatch(/Sign in/)
  })
})

test.describe('moving between screens', () => {
  test('focus goes to the new screen\'s heading (so it is read out), and the next Tab goes into the screen, not back to the menu', async ({ page }) => {
    await open(page, '/more')
    await main(page).getByRole('link', { name: /^Team/ }).click()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Team' })).toBeFocused()
    await page.keyboard.press('Tab')
    const inside = await page.evaluate(() => document.getElementById('main')!.contains(document.activeElement))
    expect(inside).toBe(true)
  })

  test('also from the menu, and when going back', async ({ page }) => {
    await open(page, '/')
    const nav = page.locator('nav[aria-label="Main"]:visible')
    await nav.getByRole('link', { name: 'Customers' }).click()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customers' })).toBeFocused()
    await page.goBack()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Home' })).toBeFocused()
  })

  test('a filter or a search does not take focus away from the box being used', async ({ page }) => {
    await open(page, '/customers')
    const search = main(page).getByRole('searchbox')
    await search.click()
    await page.keyboard.type('mehul')
    await expect(page).toHaveURL(/\?q=mehul/)
    await expect(search).toBeFocused()
  })

  test('the heading that was focused shows no ring: it is not something to press', async ({ page }) => {
    await open(page, '/more')
    await main(page).getByRole('link', { name: /^Team/ }).click()
    const heading = main(page).getByRole('heading', { level: 1, name: 'Team' })
    await expect(heading).toBeFocused()
    expect(await heading.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
  })

  test('"Skip to content" is the first Tab stop, shows itself, and puts focus on the content', async ({ page }) => {
    await open(page, '/customers')
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    expect((await skip.boundingBox())!.y).toBeGreaterThanOrEqual(0) // on screen
    await page.keyboard.press('Enter')
    await expect(main(page)).toBeFocused()
  })
})

test.describe('keyboard and sight', () => {
  test('every control reached with Tab shows where focus is', async ({ page }) => {
    test.setTimeout(240_000)
    for (const path of ['/', '/customers', '/customers/2', '/jobs', '/jobs/11', '/money', '/more', '/more/team/3', '/more/business', '/quote', '/account/password']) {
      await open(page, path)
      await page.locator('body').click({ position: { x: 1, y: 1 } })
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab')
        const shown = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null
          if (!el || el === document.body) return { ok: true, label: '' }
          const cs = getComputedStyle(el)
          return { ok: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none', label: `${el.tagName} ${(el.getAttribute('aria-label') || el.textContent || el.id || '').trim().slice(0, 30)}` }
        })
        expect(shown.ok, `${path}: ${shown.label} shows no focus ring`).toBe(true)
      }
    }
  })

  test('with "reduce motion" switched on, nothing fades or slides', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, '/customers')
    const timings = await page.evaluate(() =>
      [...document.querySelectorAll('a, button, input')].slice(0, 30).map((el) => {
        const cs = getComputedStyle(el)
        return Math.max(...cs.transitionDuration.split(',').map((d) => parseFloat(d) * (d.includes('ms') ? 0.001 : 1)))
      }),
    )
    for (const t of timings) expect(t).toBeLessThanOrEqual(0.001)
  })

  test('the page can be zoomed: the viewport does not forbid it', async ({ page }) => {
    await page.goto('/')
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content')
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)/i)
    expect(viewport).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i)
  })

  test('a form that is submitted with a mistake puts focus on the first thing to fix', async ({ page }) => {
    await open(page, '/customers/new')
    await main(page).getByRole('button', { name: /^Save customer|^Add customer|^Save/ }).click()
    await expect(main(page).getByLabel('Name', { exact: true })).toBeFocused()
    await expect(main(page).getByLabel('Name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  })
})
