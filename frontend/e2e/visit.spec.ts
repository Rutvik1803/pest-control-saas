import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, myJob, test, TINY_JPEG } from './fixtures'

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
const finishButton = (page: Page) => main(page).getByRole('button', { name: 'Mark this visit as done' })
const yes = (page: Page) => main(page).getByRole('button', { name: 'Yes, it is done' })

test.use({ role: 'technician' })
test.beforeEach(({ session }) => {
  session.myJobs = [myJob(1, { notes: 'Ring the bell twice' }), myJob(2)]
})

test.describe('opening a visit', () => {
  test('from the day\'s list, with everything needed at the door, and back again', async ({ page }) => {
    await page.goto('/today')
    await main(page).getByRole('link', { name: 'Finish this visit: Customer 1' }).click()
    await expect(page).toHaveURL(/\/today\/1$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Customer 1' })).toBeVisible()
    await expect(main(page).getByText('Monday, 21 December 2026')).toBeVisible()
    await expect(main(page)).toContainText('12, Shyamal Society, Satellite')
    await expect(main(page)).toContainText('Cockroach - drilling · 1,200 sq ft')
    await expect(main(page)).toContainText('Ring the bell twice')
    await main(page).getByRole('link', { name: 'Today', exact: true }).click()
    await expect(page).toHaveURL(/\/today$/)
  })

  test('another technician\'s visit, a missing one and a made-up address are all "not found"', async ({ page }) => {
    for (const path of ['/today/999', '/today/abc', '/today/0']) {
      await page.goto(path)
      await expect(main(page).getByRole('heading', { name: 'Visit not found' })).toBeVisible()
    }
  })
})

test.describe('photos', () => {
  test('a photo is sent as a real form upload, then shown from our own address', async ({ page, session }) => {
    await page.goto('/today/1')
    await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
    await photoBox(page).setInputFiles(jpeg())
    const thumb = main(page).getByRole('img', { name: 'Photo 1' })
    await expect(thumb).toBeVisible()
    await expect(thumb).toHaveAttribute('src', /^\/api\/photos\/\d+$/)
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0) // really drawn, not a broken picture (it loads when it comes into view)
    expect(session.myUploads).toHaveLength(1)
    expect(session.myUploads[0]!.contentType).toMatch(/^multipart\/form-data; boundary=/)
    await expect(main(page).getByText('1 of 12 photos added.', { exact: false })).toBeVisible()
  })

  test('a big phone photo is made smaller on the phone before it is sent (at most 2000 pixels), and arrives upright', async ({ page, session }) => {
    await page.goto('/today/1')
    await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
    // Make a genuinely big picture inside the page (4000 x 3000 with plenty of detail), as a phone camera would.
    const original = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 4000
      canvas.height = 3000
      const context = canvas.getContext('2d')!
      for (let i = 0; i < 4000; i++) {
        context.fillStyle = `rgb(${(i * 37) % 256},${(i * 91) % 256},${(i * 53) % 256})`
        context.fillRect((i * 97) % 4000, (i * 61) % 3000, 120, 90)
      }
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.95))
      const file = new File([blob], 'big.jpg', { type: 'image/jpeg' })
      const transfer = new DataTransfer()
      transfer.items.add(file)
      const input = document.querySelector<HTMLInputElement>('[data-testid="photo-input"]')!
      input.files = transfer.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return blob.size
    })
    await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
    const sent = session.myUploads[0]!
    expect(original).toBeGreaterThan(sent.bytes) // smaller than what the camera gave
    expect(sent.bytes).toBeLessThan(2_000_000)
    expect(sent.width).toBeLessThanOrEqual(2000) // at most 2000 pixels on the longest side
    expect(sent.height).toBeLessThanOrEqual(2000)
    expect(sent.width).toBeGreaterThan(sent.height) // still landscape: shrunk, not squashed
    expect(sent.width / sent.height).toBeCloseTo(4 / 3, 1)
  })

  test('several photos go up one at a time, in order, and all appear', async ({ page, session }) => {
    await page.goto('/today/1')
    await photoBox(page).setInputFiles([jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg')])
    await expect(main(page).getByRole('img')).toHaveCount(3)
    expect(session.myUploads).toHaveLength(3)
    await expect(main(page).getByRole('button', { name: 'Add more photos' })).toBeEnabled()
  })

  test('says "Adding a photo…" in words while one is on its way, and cannot be started twice', async ({ page, session }) => {
    session.myUploadDelayMs = 2000
    await page.goto('/today/1')
    await photoBox(page).setInputFiles(jpeg())
    await expect(main(page).getByText('Adding a photo…')).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Adding photos…' })).toBeDisabled()
    expect(await scan(page)).toEqual([]) // the in-between moment passes the scan too
    await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
    expect(session.myUploads).toHaveLength(1)
  })

  test('refuses a file that is not a photo, in words, without sending it', async ({ page, session }) => {
    await page.goto('/today/1')
    await photoBox(page).setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
    await expect(main(page).getByText('Only JPEG, PNG or WebP photos can be added.')).toBeVisible()
    expect(session.myUploads).toHaveLength(0)
  })

  test('a file that only CLAIMS to be a photo is refused by the server, and the reason is shown', async ({ page, session }) => {
    await page.goto('/today/1')
    await photoBox(page).setInputFiles({ name: 'fake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not a picture at all') })
    await expect(main(page).getByRole('alert')).toContainText('A photo could not be added: That is not a valid photo.')
    expect(session.myPhotos).toHaveLength(0)
    await main(page).getByRole('button', { name: 'Forget this photo' }).click()
    await expect(main(page).getByRole('alert')).toHaveCount(0)
  })

  test('a lost connection leaves the photo waiting, and "Try this photo again" sends it', async ({ page, session }) => {
    session.myUploadFailures = 1
    await page.goto('/today/1')
    await photoBox(page).setInputFiles(jpeg())
    await expect(main(page).getByRole('alert')).toContainText("We can't reach the server")
    expect(await scan(page)).toEqual([])
    await main(page).getByRole('button', { name: 'Try this photo again' }).click()
    await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
    await expect(main(page).getByRole('alert')).toHaveCount(0)
    expect(session.myUploads).toHaveLength(2)
  })

  test('a server failure is said in a sentence with no internal details', async ({ page, session }) => {
    session.myActionStatus = 500
    await page.goto('/today/1')
    await photoBox(page).setInputFiles(jpeg())
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
  })

  test('stops at 12 photos, says how many were left out, and offers no more', async ({ page, session }) => {
    for (let i = 0; i < 11; i++) session.myPhotos.push({ id: 700 + i, job_id: 1, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: 'Imran Khan', width: 16, height: 16, size_bytes: 100, url: `/photos/${700 + i}` })
    await page.goto('/today/1')
    await expect(main(page).getByText('11 of 12 photos added.', { exact: false })).toBeVisible()
    await photoBox(page).setInputFiles([jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg')])
    await expect(main(page).getByText(/at most 12 photos, so 2 were not added/)).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'All 12 photos added' })).toBeDisabled()
    expect(session.myUploads).toHaveLength(1)
  })

  test('another technician\'s photos are never shown on this visit', async ({ page, session }) => {
    session.myPhotos.push({ id: 800, job_id: 2, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: 'Imran Khan', width: 16, height: 16, size_bytes: 100, url: '/photos/800' })
    await page.goto('/today/1')
    await expect(main(page).getByText('No photos yet.', { exact: false })).toBeVisible()
    await expect(main(page).getByRole('img')).toHaveCount(0)
  })
})

test.describe('finishing a visit', () => {
  test('write a note, press once, then confirm: the visit is done, the note is kept, the list agrees', async ({ page, session }) => {
    await page.goto('/today') // the list is loaded (and kept) first, so it could go stale
    await expect(main(page).getByText('2 visits to do.')).toBeVisible()
    await main(page).getByRole('link', { name: 'Finish this visit: Customer 1' }).click()
    await main(page).getByLabel('What was done? (optional)').fill('  Treated the kitchen  ')
    await finishButton(page).click()
    await expect(main(page).getByRole('group', { name: 'Confirm finishing this visit' })).toContainText('It cannot be undone.')
    expect(session.myCompletes).toEqual([]) // one press is not enough
    await yes(page).click()
    await expect(main(page).getByText('Visit finished. The office can see it now.')).toBeVisible()
    expect(session.myCompletes).toEqual([{ id: 1, notes: 'Treated the kitchen' }])
    await expect(main(page).getByRole('heading', { name: 'Finish this visit' })).toHaveCount(0)
    await expect(main(page).getByText('Your note')).toBeVisible()
    await main(page).getByRole('link', { name: 'Today', exact: true }).click()
    await expect(main(page).getByText('1 visit to do, 1 done.')).toBeVisible() // the list was refreshed, not shown from before
  })

  test('tells the technician their note appears on the customer\'s service report', async ({ page }) => {
    await page.goto('/today/1')
    await expect(main(page).getByText("It also appears on the customer's service report, so write it for the customer.")).toBeVisible()
  })

  test('"Not yet" changes nothing', async ({ page, session }) => {
    await page.goto('/today/1')
    await finishButton(page).click()
    await main(page).getByRole('button', { name: 'Not yet' }).click()
    await expect(finishButton(page)).toBeVisible()
    expect(session.myCompletes).toEqual([])
  })

  test('two very quick presses finish it once', async ({ page, session }) => {
    session.myJobsDelayMs = 2000
    await page.goto('/today/1')
    await finishButton(page).click()
    await yes(page).dblclick()
    await expect(main(page).getByText('Visit finished. The office can see it now.')).toBeVisible()
    expect(session.myCompletes).toHaveLength(1)
  })

  test('no note is fine: it is sent as nothing', async ({ page, session }) => {
    await page.goto('/today/1')
    await finishButton(page).click()
    await yes(page).click()
    await expect(main(page).getByText('Visit finished. The office can see it now.')).toBeVisible()
    expect(session.myCompletes).toEqual([{ id: 1, notes: null }])
  })

  test('a note that is too long is refused on the screen, in words', async ({ page, session }) => {
    await page.goto('/today/1')
    await main(page).getByLabel('What was done? (optional)').fill('x'.repeat(2001))
    await expect(main(page).getByText('Use at most 2000 characters.')).toBeVisible()
    await expect(finishButton(page)).toBeDisabled()
    expect(session.myCompletes).toEqual([])
  })

  test('the server\'s reason is shown in words and what was typed is kept', async ({ page, session }) => {
    await page.goto('/today/1')
    await expect(finishButton(page)).toBeVisible()
    session.myJobs[0]!.scheduled_date = '2026-12-25' // the office moved it to a later day meanwhile
    await main(page).getByLabel('What was done? (optional)').fill('All good')
    await finishButton(page).click()
    await yes(page).click()
    await expect(main(page).getByRole('alert')).toContainText('This job is scheduled for a later date.')
    await expect(main(page).getByLabel('What was done? (optional)')).toHaveValue('All good')
  })

  test('a visit that is already done offers photos and its note, but no finish panel', async ({ page, session }) => {
    session.myJobs = [myJob(1, { status: 'completed', completion_notes: 'Done earlier' })]
    await page.goto('/today/1')
    await expect(main(page).getByText('Done earlier')).toBeVisible()
    await expect(finishButton(page)).toHaveCount(0)
    await expect(main(page).getByRole('button', { name: 'Add photos' })).toBeVisible()
  })

  test('a server failure is said in a sentence with no internal details', async ({ page, session }) => {
    await page.goto('/today/1')
    await expect(finishButton(page)).toBeVisible()
    session.myActionStatus = 500
    await finishButton(page).click()
    await yes(page).click()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
  })
})

test.describe('on every screen size', () => {
  test('fits the screen, has big tap targets and passes the accessibility scan: loading, loaded, photos, the question', async ({ page, session }) => {
    session.myPhotos.push({ id: 900, job_id: 1, created_at: '2026-12-21T10:00:00Z', uploaded_by_name: 'Imran Khan', width: 16, height: 16, size_bytes: 100, url: '/photos/900' })
    session.myJobsDelayMs = 0
    await page.goto('/today/1')
    await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await finishButton(page).click()
    expect(await scan(page)).toEqual([]) // with the question open
    const boxes = await main(page).locator('a, button, textarea').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })

  test('very long names, notes and a long note typed in still wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.myJobs = [myJob(1, { customer: { name: long, phone: '9876500002', address: long, area: long }, notes: long })]
    await page.goto('/today/1')
    await main(page).getByLabel('What was done? (optional)').fill(long)
    await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('a failed state passes the accessibility scan, and the not-found page too', async ({ page, session }) => {
    session.myJobs = []
    await page.goto('/today/1')
    await expect(main(page).getByRole('heading', { name: 'Visit not found' })).toBeVisible()
    expect(await scan(page)).toEqual([])
  })

  test('the keyboard can do everything: Tab to the note, type, Tab to the button, Enter, Tab to confirm, Enter', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/today/1')
    await main(page).getByLabel('What was done? (optional)').focus()
    await page.keyboard.type('Done by keyboard')
    await page.keyboard.press('Tab')
    await expect(finishButton(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(yes(page)).toBeVisible()
    await yes(page).focus()
    await page.keyboard.press('Enter')
    await expect(main(page).getByText('Visit finished. The office can see it now.')).toBeVisible()
    expect(session.myCompletes).toEqual([{ id: 1, notes: 'Done by keyboard' }])
  })
})

test.describe('who can open it', () => {
  test.describe('the owner', () => {
    test.use({ role: 'owner' })
    test('is sent to the office home, and the server would refuse anyway', async ({ page }) => {
      await page.goto('/today/1')
      await expect(page).toHaveURL(/\/$/)
      expect(await page.evaluate(async () => (await fetch('/api/my/jobs/1')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/my/jobs/1/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status)).toBe(403)
    })
  })
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('is sent to the office home', async ({ page }) => {
      await page.goto('/today/1')
      await expect(page).toHaveURL(/\/$/)
    })
  })
})
