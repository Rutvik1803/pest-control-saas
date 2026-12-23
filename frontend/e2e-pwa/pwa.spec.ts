import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Page } from '@playwright/test'

import { expect, test } from '../e2e/fixtures'

const main = (page: Page) => page.getByRole('main')
const offlineBar = (page: Page) => page.getByRole('status').filter({ hasText: 'You are offline.' })

/** Waits until the worker has installed, taken over, and is answering for this page. */
async function controlled(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}
const cachedPaths = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = []
    for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) out.push(`${name} ${new URL(request.url).pathname}`)
    return out
  })

test.describe('installable', () => {
  test('the page names its manifest, icons and colours', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#086733')
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/apple-touch-icon.png')
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/)
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg')
  })

  test('the manifest has what a browser needs to offer installing, and every icon it names really is that size', async ({ page, request }) => {
    const response = await request.get('/manifest.webmanifest')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toMatch(/json/)
    const manifest = await response.json()
    expect(manifest).toMatchObject({ name: 'Pest Control', short_name: 'Pest Control', start_url: '/', scope: '/', display: 'standalone', theme_color: '#086733', background_color: '#ffffff' })
    const purposes = manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`).sort()
    expect(purposes).toEqual(['192x192 any', '512x512 any', '512x512 maskable'])
    await page.goto('/')
    for (const icon of manifest.icons as { src: string; sizes: string; type: string }[]) {
      const image = await request.get(icon.src)
      expect(image.status(), icon.src).toBe(200)
      expect(image.headers()['content-type'], icon.src).toBe('image/png')
      const size = await page.evaluate(async (src) => {
        const img = new Image()
        img.src = src
        await img.decode()
        return `${img.naturalWidth}x${img.naturalHeight}`
      }, icon.src)
      expect(size, icon.src).toBe(icon.sizes)
    }
    const apple = await page.evaluate(async () => {
      const img = new Image()
      img.src = '/icons/apple-touch-icon.png'
      await img.decode()
      return `${img.naturalWidth}x${img.naturalHeight}`
    })
    expect(apple).toBe('180x180')
  })

  test('the worker file is served as script, stamped with this build, and never from a stale copy', async ({ request }) => {
    const response = await request.get('/sw.js')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toMatch(/javascript/)
    const text = await response.text()
    expect(text).toMatch(/const BUILD = '[a-f0-9]{16}'/)
    expect(text).not.toContain('__BUILD_ID__')
  })
})

test.describe('the app is in pieces', () => {
  const assets = join(import.meta.dirname, '..', 'dist', 'assets')

  test('the start-up file is small, and the libraries are in their own file (so an update downloads only what changed)', async () => {
    const html = readFileSync(join(import.meta.dirname, '..', 'dist', 'index.html'), 'utf8')
    const entry = /<script[^>]+src="\/assets\/(index-[^"]+\.js)"/.exec(html)![1]!
    expect(statSync(join(assets, entry)).size, 'the start-up file').toBeLessThan(120 * 1024)
    const vendor = readdirSync(assets).filter((f) => /^vendor-.*\.js$/.test(f))
    expect(vendor).toHaveLength(1)
    expect(statSync(join(assets, vendor[0]!)).size).toBeGreaterThan(200 * 1024) // React and the other libraries
    const screens = readdirSync(assets).filter((f) => /^(TeamPage|ActivityPage|BusinessPage|QuotePage|CustomerPage|JobPage)-.*\.js$/.test(f))
    expect(screens.length).toBe(6) // each of these screens is its own piece
  })

  test('every piece is saved on the phone at install, so a screen never opened before still opens with no signal', async ({ page, context }) => {
    await page.goto('/')
    await controlled(page)
    const kept = (await cachedPaths(page)).map((k) => k.split(' ')[1]!)
    const built = readdirSync(assets).filter((f) => /\.(js|css)$/.test(f)).map((f) => `/assets/${f}`)
    expect(built.length).toBeGreaterThan(30)
    for (const file of built) expect(kept, file).toContain(file)
    // A screen not opened so far in this session: the signal goes, then it is opened.
    await context.setOffline(true)
    await page.goto('/more/team')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Team' })).toBeVisible()
    await expect(main(page).getByRole('alert')).toHaveCount(0) // no "could not be loaded"
    await page.goto('/more/activity')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Activity log' })).toBeVisible()
  })
})

test.describe('the service worker', () => {
  test('installs, takes over, and keeps the page and the built files, nothing else', async ({ page }) => {
    await page.goto('/')
    await controlled(page)
    const kept = await cachedPaths(page)
    expect(kept.length).toBeGreaterThanOrEqual(3)
    for (const entry of kept) expect(entry, entry).toMatch(/^app-[a-f0-9]{16} (\/index\.html|\/assets\/[^/]+)$/)
    expect(kept.some((k) => k.endsWith('/index.html'))).toBe(true)
    expect(kept.some((k) => k.endsWith('.js'))).toBe(true)
    expect(kept.some((k) => k.endsWith('.css'))).toBe(true)
  })

  test('data is never kept: after looking at customers, jobs, bills and more, nothing from /api is on the phone', async ({ page, session }) => {
    session.customers = session.customers.map((c) => (c.id === 2 ? { ...c, name: 'Zqxv Unique Customer', phone: '9123400055', area: 'Zqxv Quarter' } : c))
    await page.goto('/customers')
    await controlled(page)
    for (const path of ['/customers', '/customers/2', '/jobs', '/money', '/more/team', '/more/activity']) {
      await page.goto(path)
      await expect(main(page)).toBeVisible()
    }
    const kept = await cachedPaths(page)
    for (const entry of kept) expect(entry, entry).not.toMatch(/ \/api(\/|$)/) // (a built file may be NAMED api-abc.js: it is the path that must not be /api)
    for (const entry of kept) expect(entry, entry).toMatch(/\/(index\.html|assets\/[^/]+)$/)
    const everything = await page.evaluate(async () => {
      let text = ''
      for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) text += await (await (await caches.open(name)).match(request))!.clone().text()
      return text
    })
    for (const personal of ['Zqxv Unique Customer', '9123400055', 'Zqxv Quarter']) expect(everything, personal).not.toContain(personal)
    await expect(main(page)).toBeVisible()
  })

  test('the app opens with no signal at all, at any of its addresses, and says it is offline', async ({ page, context, session }) => {
    await page.goto('/')
    await controlled(page)
    await expect(main(page)).toBeVisible()
    await context.setOffline(true)
    session.networkDown = true
    for (const path of ['/', '/customers/2', '/more/team/3']) {
      await page.goto(path)
      await expect(page.locator('#root')).not.toBeEmpty()
      await expect(offlineBar(page)).toBeVisible()
      await expect(page).toHaveTitle('Pest Control')
    }
    await expect(page.getByRole('alert').or(page.getByText(/can't reach the server/i)).first()).toBeVisible() // the usual friendly message, from the app itself
    await context.setOffline(false)
    session.networkDown = false
    await expect(offlineBar(page)).toHaveCount(0)
  })

  test('a page the server makes for printing (a bill) is never answered by the worker, even when it is opened as an address', async ({ page }) => {
    await page.goto('/')
    await controlled(page)
    await page.route('**/api/invoices/9/bill', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Bill</title><h1>PRINTED BILL 9</h1>' }))
    await page.goto('/api/invoices/9/bill')
    await expect(page.getByRole('heading', { name: 'PRINTED BILL 9' })).toBeVisible()
    await expect(page.locator('#root')).toHaveCount(0) // it is the server's page, not the app
  })

  test('a new version waits, is offered, and takes over only when the person taps Update now', async ({ page }) => {
    // Edits the built worker file on disk, so one project only (the file is shared), and puts it back afterwards.
    test.skip(test.info().project.name !== 'desktop', 'the built file is shared, so this runs once')
    const file = join(import.meta.dirname, '..', 'dist', 'sw.js')
    const original = readFileSync(file, 'utf8')
    try {
      await page.goto('/')
      await controlled(page)
      const before = (await cachedPaths(page))[0]!.split(' ')[0]!
      // From now on the server's worker file is a different build (as after a deployment): same length, another fingerprint.
      writeFileSync(file, original.replace(/const BUILD = '[a-f0-9]{16}'/, "const BUILD = 'ffffffffffffffff'"))
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update())
      await expect(page.getByRole('status').filter({ hasText: 'A new version of the app is ready.' })).toBeVisible()
      // It is waiting: the old version is still the one running, and the page was not reloaded.
      expect(await page.evaluate(() => navigator.serviceWorker.controller!.state)).toBe('activated')
      expect(await cachedPaths(page)).toEqual(expect.arrayContaining([expect.stringContaining(before), expect.stringContaining('app-ffffffffffffffff')]))
      await page.getByRole('button', { name: 'Update now' }).click()
      // (The page reloads while this is being watched, and a question asked in the middle of a reload fails: that is not the answer, so ask again.)
      await expect
        .poll(async () => {
          try {
            return [...new Set((await cachedPaths(page)).map((k) => k.split(' ')[0]))]
          } catch {
            return ['reloading']
          }
        })
        .toEqual(['app-ffffffffffffffff']) // the old files are gone
      await expect(page.getByRole('status').filter({ hasText: 'A new version of the app is ready.' })).toHaveCount(0) // the page reloaded onto the new version
      await expect(main(page)).toBeVisible()
    } finally {
      writeFileSync(file, original)
    }
  })
})
