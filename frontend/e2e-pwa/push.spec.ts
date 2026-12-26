import type { BrowserContext, CDPSession, Page } from '@playwright/test'

import { expect, test } from '../e2e/fixtures'

/**
 * A real push message delivered to the BUILT app's real service worker, in a real Chrome. The browser is told a message arrived
 * (the way a push service would), and the notification the worker showed is read back. What happens when a notification is
 * tapped cannot be driven from here; that is tested by running the worker's code (src/pwa/swPush.test.ts).
 */
const ORIGIN = 'http://localhost:4173'

type Shown = { title: string; body: string; tag: string; url: string | undefined }

async function workerFor(page: Page, context: BrowserContext): Promise<{ cdp: CDPSession; registrationId: string }> {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  const cdp = await context.newCDPSession(page)
  const found = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', (event: { registrations: { registrationId: string; scopeURL: string }[] }) => {
      const mine = event.registrations.find((r) => r.scopeURL.startsWith(ORIGIN))
      if (mine) resolve(mine.registrationId)
    })
  })
  await cdp.send('ServiceWorker.enable')
  return { cdp, registrationId: await found }
}

const shown = (page: Page): Promise<Shown[]> =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    return (await registration.getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: (n.data as { url?: string } | null)?.url }))
  })

async function push(cdp: CDPSession, registrationId: string, data: string) {
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: ORIGIN, registrationId, data })
}

test.describe('the built service worker and a push message', () => {
  test.use({ role: 'technician' })

  test('shows the message as a notification with its words and the address to open', async ({ page, context }) => {
    await context.grantPermissions(['notifications'], { origin: ORIGIN })
    await page.goto('/')
    const { cdp, registrationId } = await workerFor(page, context)
    await push(cdp, registrationId, JSON.stringify({ kind: 'job_assigned', title: 'New job assigned', body: 'Open the app to see your visits.', url: '/today' }))
    await expect.poll(() => shown(page)).toEqual([{ title: 'New job assigned', body: 'Open the app to see your visits.', tag: 'job_assigned', url: '/today' }])
  })

  test('still shows a notification, named after the app, when the message is not what was expected', async ({ page, context }) => {
    await context.grantPermissions(['notifications'], { origin: ORIGIN })
    await page.goto('/')
    const { cdp, registrationId } = await workerFor(page, context)
    await push(cdp, registrationId, 'this is not json at all')
    await expect.poll(() => shown(page)).toEqual([{ title: 'Pest Control', body: '', tag: 'general', url: '/' }])
  })

  test('turns an address outside the app into the start page', async ({ page, context }) => {
    await context.grantPermissions(['notifications'], { origin: ORIGIN })
    await page.goto('/')
    const { cdp, registrationId } = await workerFor(page, context)
    await push(cdp, registrationId, JSON.stringify({ title: 'Look', body: 'x', url: 'https://evil.example/phish' }))
    await expect.poll(() => shown(page)).toEqual([{ title: 'Look', body: 'x', tag: 'general', url: '/' }])
  })

  test('a push neither fetches anything from the server nor changes what the worker keeps', async ({ page, context, requests }) => {
    await context.grantPermissions(['notifications'], { origin: ORIGIN })
    await page.goto('/')
    const { cdp, registrationId } = await workerFor(page, context)
    const caches = () => page.evaluate(async () => (await window.caches.keys()).sort())
    const before = { names: await caches(), requests: requests.length }
    await push(cdp, registrationId, JSON.stringify({ title: 'x', body: 'y', url: '/today' }))
    await expect.poll(async () => (await shown(page)).length).toBe(1)
    expect(await caches()).toEqual(before.names)
    expect(requests.slice(before.requests).filter((url) => new URL(url).pathname.startsWith('/api/'))).toEqual([]) // nothing asked of the API
  })
})
