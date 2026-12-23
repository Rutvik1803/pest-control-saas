import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, fakeJob, test, TINY_JPEG, type FakePhoto } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const photoBox = (page: Page) => page.getByTestId('photo-input')
const jpeg = (name = 'photo.jpg') => ({ name, mimeType: 'image/jpeg', buffer: TINY_JPEG })
const photo = (id: number, jobId: number, over: Partial<FakePhoto> = {}): FakePhoto => ({ id, job_id: jobId, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: 'Imran Khan', width: 16, height: 16, size_bytes: 100, url: `/photos/${id}`, ...over })

test.beforeEach(({ session }) => {
  session.jobs = [
    fakeJob(21, { scheduled_date: '2026-12-22' }),
    fakeJob(22, { status: 'completed', scheduled_date: '2026-12-21' }),
    fakeJob(23, { status: 'quoted', scheduled_date: null, technician: null }),
    fakeJob(24, { status: 'cancelled', scheduled_date: '2026-12-22' }),
  ]
})

test.describe("a job's photos, for the office", () => {
  test('shows what the technician took, who added each, and opens one full size in a new tab', async ({ page, session, context }) => {
    session.myPhotos = [photo(900, 21), photo(901, 21, { uploaded_by_name: 'Ravi Shah' }), photo(902, 22)]
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('img')).toHaveCount(2) // only this job's photos
    await expect(main(page).getByText('Added by Imran Khan')).toBeVisible()
    await expect(main(page).getByText('Added by Ravi Shah')).toBeVisible()
    await expect(main(page).getByText('2 of 12 photos added.', { exact: false })).toBeVisible()
    const link = main(page).getByRole('link', { name: 'Open photo 1 full size' })
    const [popup] = await Promise.all([context.waitForEvent('page'), link.click()])
    await expect(popup).toHaveURL(/\/api\/photos\/900$/)
    await popup.close()
  })

  test('the office can add a photo for a scheduled job', async ({ page, session }) => {
    await page.goto('/jobs/21')
    await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
    await photoBox(page).setInputFiles(jpeg())
    await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
    expect(session.myUploads).toHaveLength(1)
    expect(session.myUploads[0]!.jobId).toBe(21)
    await expect(main(page).getByText('Added by Asha Patel')).toBeVisible()
  })

  test('a quote has no photo area; a cancelled job keeps its photos but takes no more', async ({ page, session }) => {
    session.myPhotos = [photo(900, 24)]
    await page.goto('/jobs/23')
    await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
    await expect(main(page).getByRole('heading', { name: 'Photos' })).toHaveCount(0)
    await page.goto('/jobs/24')
    await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
    await expect(main(page).getByRole('button', { name: /Add (more )?photos/ })).toHaveCount(0)
    await expect(main(page).getByText('New photos cannot be added to this job.')).toBeVisible()
  })

  test('deleting asks first, says it is for good, and only the chosen photo goes', async ({ page, session }) => {
    session.myPhotos = [photo(900, 21), photo(901, 21)]
    await page.goto('/jobs/21')
    await main(page).getByRole('button', { name: 'Delete photo 1' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm deleting photo 1' })).toContainText('This cannot be undone.')
    await main(page).getByRole('button', { name: 'Keep it' }).click()
    expect(session.photoDeletes).toEqual([])
    await main(page).getByRole('button', { name: 'Delete photo 1' }).click()
    await main(page).getByRole('button', { name: 'Yes, delete it' }).click()
    await expect(main(page).getByRole('group', { name: /Confirm deleting/ })).toHaveCount(0) // the server has answered and the question has closed
    await expect(main(page).getByRole('img')).toHaveCount(1)
    expect(session.photoDeletes).toEqual([900])
    await page.reload()
    await expect(main(page).getByRole('img')).toHaveCount(1) // really gone on the server
  })

  test('two very quick presses delete once', async ({ page, session }) => {
    session.myPhotos = [photo(900, 21)]
    session.photoDeleteDelayMs = 2000
    await page.goto('/jobs/21')
    await main(page).getByRole('button', { name: 'Delete photo 1' }).click()
    await main(page).getByRole('button', { name: 'Yes, delete it' }).dblclick()
    await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
    expect(session.photoDeletes).toEqual([900])
  })

  test('a server failure while deleting is said in a sentence with no internal details, inside the question', async ({ page, session }) => {
    session.myPhotos = [photo(900, 21)]
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('img')).toHaveCount(1)
    session.myActionStatus = 500
    await main(page).getByRole('button', { name: 'Delete photo 1' }).click()
    await main(page).getByRole('button', { name: 'Yes, delete it' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm deleting photo 1' }).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    expect(session.myPhotos).toHaveLength(1)
  })

  test('shows an uploader\'s name as plain text', async ({ page, session }) => {
    session.myPhotos = [photo(900, 21, { uploaded_by_name: '<img src=x onerror="window.__pwned=1">' })]
    await page.goto('/jobs/21')
    await expect(main(page)).toContainText('Added by <img src=x onerror="window.__pwned=1">')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  })

  test('the keyboard can do everything: Tab to Delete, Enter, then Enter on the confirmation', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    session.myPhotos = [photo(900, 21)]
    await page.goto('/jobs/21')
    await main(page).getByRole('button', { name: 'Delete photo 1' }).focus()
    await page.keyboard.press('Enter')
    await main(page).getByRole('button', { name: 'Yes, delete it' }).focus()
    await page.keyboard.press('Enter')
    await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
  })

  test('very long uploader names and customer names wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.myPhotos = [photo(900, 21, { uploaded_by_name: long })]
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('img')).toHaveCount(1)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan, with the delete question open too', async ({ page, session }) => {
    session.myPhotos = [photo(900, 21), photo(901, 21), photo(902, 21)]
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('img')).toHaveCount(3)
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await main(page).getByRole('button', { name: 'Delete photo 2' }).click()
    expect(await scan(page)).toEqual([])
    const boxes = await main(page).getByRole('region', { name: 'Photos' }).locator('a, button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })
})

test.describe('the service report', () => {
  test('is offered for a finished job: it opens in a new tab as the server\'s page, and says what is on it', async ({ page, session, context }) => {
    await page.goto('/jobs/22')
    const card = main(page).getByRole('region', { name: 'Service report for the customer' })
    await expect(card).toContainText("never shows prices, the technician's name or their pay")
    await expect(card).toContainText('To print it or save it as a PDF')
    const [popup] = await Promise.all([context.waitForEvent('page'), card.getByRole('link', { name: /Open the service report/ }).click()])
    await expect(popup).toHaveURL(/\/api\/jobs\/22\/report$/)
    await expect(popup.getByRole('heading', { name: 'SERVICE REPORT' })).toBeVisible()
    expect(session.reportsOpened).toEqual([22])
    await popup.close()
  })

  test('is not offered for a quote, a scheduled job or a cancelled one (the server would refuse: 409)', async ({ page }) => {
    for (const id of [21, 23, 24]) {
      await page.goto(`/jobs/${id}`)
      await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
      await expect(main(page).getByRole('link', { name: /service report/i })).toHaveCount(0)
    }
  })

  test('passes the accessibility scan, fits the screen and has a big enough link', async ({ page }) => {
    await page.goto('/jobs/22')
    const link = main(page).getByRole('link', { name: /Open the service report/ })
    await expect(link).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(Math.round((await link.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
  })

  test('the server refuses a report for an unfinished job, whatever the screen shows', async ({ page }) => {
    await page.goto('/jobs/21')
    expect(await page.evaluate(async () => (await fetch('/api/jobs/21/report')).status)).toBe(409)
  })
})

test.describe('who can use them', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can see, add and delete photos and open the report', async ({ page, session }) => {
      session.myPhotos = [photo(900, 22)]
      await page.goto('/jobs/22')
      await main(page).getByRole('button', { name: 'Delete photo 1' }).click()
      await main(page).getByRole('button', { name: 'Yes, delete it' }).click()
      await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
      await expect(main(page).getByRole('link', { name: /Open the service report/ })).toBeVisible()
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered away, and the server refuses the office photo, delete and report calls', async ({ page, session }) => {
      session.myPhotos = [photo(900, 22)]
      await page.goto('/jobs/22')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/jobs/22/photos')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/jobs/22/report')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/photos/900', { method: 'DELETE' })).status)).toBe(403)
      expect(session.photoDeletes).toEqual([])
    })
  })
})
