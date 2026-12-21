import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, addDays, api, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const photoBox = (page: Page) => page.getByTestId('photo-input')

async function technicianPage(browser: Browser) {
  const context = await browser.newContext(test.info().project.use)
  const page = await context.newPage()
  await signIn(page, 'T')
  return { page, context }
}

async function setup(page: Page, tag: string) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), address: `7 ${tag} Road`, area: 'Bopal' }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  const other = await made(api(page, 'POST', '/users', { name: `Other ${tag}`, phone: freshPhone(), password: `Pw-${tag}-correct-horse-9`, role: 'technician', job_cut: '200.00' }), 201)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const lines = [{ service_id: service.id, area_sqft: '400' }]
  const job = (over: Record<string, unknown>) => made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines, ...over }), 201)
  return { me, other, today, job }
}

/** Puts a picture into the page's photo box, as if chosen from the phone's gallery. `noise` makes a photo too big for the server to take as it is. */
async function choosePicture(page: Page, kind: { width: number; height: number; noise?: boolean; name?: string }) {
  await expect(photoBox(page)).toBeAttached() // the page has drawn its photo box
  return page.evaluate(async ({ width, height, noise, name }) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    if (noise) {
      const data = context.createImageData(width, height)
      for (let at = 0; at < data.data.length; at += 65_536) crypto.getRandomValues(data.data.subarray(at, Math.min(at + 65_536, data.data.length)))
      context.putImageData(data, 0, 0)
    } else {
      context.fillStyle = '#4a7'
      context.fillRect(0, 0, width, height)
    }
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', noise ? 1 : 0.8))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], name ?? 'photo.jpg', { type: 'image/jpeg' }))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photo-input"]')!
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return blob.size
  }, { width: kind.width, height: kind.height, noise: kind.noise ?? false, name: kind.name })
}

test('a photo too big for the server is made smaller on the phone, stored, and shown; then the visit is finished with a note', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, today, job } = await setup(page, tag)
  const visit = await job({ technician_id: me.id, scheduled_date: addDays(today, 1) }) // tomorrow: it has a reminder to be skipped
  await made(api(page, 'PATCH', `/jobs/${visit.id}`, { scheduled_date: today }), 200) // moved to today
  const t = await technicianPage(browser)

  await t.page.goto('/today')
  await main(t.page).getByRole('link', { name: new RegExp(`^Finish this visit: Cust ${tag}`) }).click()
  await expect(main(t.page).getByRole('heading', { level: 1, name: `Cust ${tag}` })).toBeVisible()
  await expect(main(t.page)).toContainText(`7 ${tag} Road, Bopal`)

  // Over the server's 8 MB limit as the camera made it: only possible because the phone shrinks it first.
  const original = await choosePicture(t.page, { width: 4200, height: 3150, noise: true })
  expect(original, 'the test picture must be too big for the server as it is').toBeGreaterThan(8_000_000)
  const thumb = main(t.page).getByRole('img', { name: 'Photo 1' })
  await expect(thumb).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0) // drawn, from the real server (it loads when it comes into view)

  const stored = ((await api(t.page, 'GET', `/my/jobs/${visit.id}/photos`)).json as { id: number; width: number; height: number; size_bytes: number }[])
  expect(stored).toHaveLength(1)
  expect(stored[0]!.width).toBeLessThanOrEqual(2000)
  expect(stored[0]!.width / stored[0]!.height).toBeCloseTo(4200 / 3150, 1)
  expect(stored[0]!.size_bytes).toBeLessThan(8_000_000)

  await main(t.page).getByLabel('What was done? (optional)').fill(`Treated ${tag}`)
  await main(t.page).getByRole('button', { name: 'Mark this visit as done' }).click()
  await main(t.page).getByRole('button', { name: 'Yes, it is done' }).click()
  await expect(main(t.page).getByText('Visit finished. The office can see it now.')).toBeVisible()

  // What the office sees: finished, the note, the warranty started, the confirmation reminder skipped, the photo there.
  const done = (await api(page, 'GET', `/jobs/${visit.id}`)).json
  expect(done.status).toBe('completed')
  expect(done.completion_notes).toBe(`Treated ${tag}`)
  expect(done.items[0].warranty_ends_on).toBe(addDays(today, 0).replace(/^(\d{4})-/, (_, y) => `${Number(y) + 2}-`)) // 24 months from today
  const reminders = (await api(page, 'GET', '/reminders?status=all&when=all&limit=100')).json as { job_id: number; kind: string; status: string }[]
  expect(reminders.find((r) => r.job_id === visit.id && r.kind === 'job_confirmation')?.status).toBe('skipped')
  expect(((await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as unknown[]).length).toBe(1)
  await t.page.goto('/today')
  await expect(main(t.page).getByText(/All done: \d+ visits? finished\./).or(main(t.page).getByText(/\d+ visits? to do, \d+ done\./))).toBeVisible()
  await t.context.close()
})

test('the server\'s own checks show on the screen: a fake photo, a full visit, and a visit that is not yours', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, other, today, job } = await setup(page, tag)
  const mine = await job({ technician_id: me.id, scheduled_date: today })
  const theirs = await job({ technician_id: other.id, scheduled_date: today })
  const t = await technicianPage(browser)

  await t.page.goto(`/today/${mine.id}`)
  // A file that only claims to be a photo.
  await photoBox(t.page).setInputFiles({ name: 'fake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not a picture at all') })
  await expect(main(t.page).getByRole('alert')).toContainText('A photo could not be added: That is not a valid photo.')
  await main(t.page).getByRole('button', { name: 'Forget this photo' }).click()
  expect(((await api(t.page, 'GET', `/my/jobs/${mine.id}/photos`)).json as unknown[]).length).toBe(0)

  // Twelve small ones fill the visit; the screen then offers no more, and the server would refuse a 13th anyway.
  for (let i = 0; i < 12; i++) {
    await choosePicture(t.page, { width: 64, height: 48 })
    await expect(main(t.page).getByRole('img')).toHaveCount(i + 1, { timeout: 30_000 })
  }
  await expect(main(t.page).getByRole('button', { name: 'All 12 photos added' })).toBeDisabled()
  const thirteenth = await t.page.evaluate(async (id) => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'p.jpg')
    const r = await fetch(`/api/my/jobs/${id}/photos`, { method: 'POST', body: form })
    return { status: r.status, body: await r.json() }
  }, mine.id)
  expect(thirteenth.status).toBe(409)

  // Someone else's visit: not found on the screen and in every call, never their customer's details.
  await t.page.goto(`/today/${theirs.id}`)
  await expect(main(t.page).getByRole('heading', { name: 'Visit not found' })).toBeVisible()
  await expect(t.page.locator('body')).not.toContainText(`Cust ${tag}`)
  expect((await api(t.page, 'GET', `/my/jobs/${theirs.id}/photos`)).status).toBe(404)
  expect((await api(t.page, 'POST', `/my/jobs/${theirs.id}/complete`, {})).status).toBe(404)
  await t.context.close()
})

test('photos are private: not without signing in, not for another technician, not for another business, and the office can see them', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, today, job } = await setup(page, tag)
  const visit = await job({ technician_id: me.id, scheduled_date: today })
  const t = await technicianPage(browser)
  await t.page.goto(`/today/${visit.id}`)
  await choosePicture(t.page, { width: 640, height: 480 })
  await expect(main(t.page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
  const photo = ((await api(t.page, 'GET', `/my/jobs/${visit.id}/photos`)).json as { id: number }[])[0]!

  // The office can see it.
  expect((await api(page, 'GET', `/photos/${photo.id}`)).status).toBe(200)
  expect(((await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as unknown[]).length).toBe(1)
  // Nobody signed in cannot.
  const stranger = await browser.newContext()
  const strangerPage = await stranger.newPage()
  await strangerPage.goto('http://localhost:5173/login')
  expect((await api(strangerPage, 'GET', `/photos/${photo.id}`)).status).toBe(401)
  await stranger.close()
  // Another business cannot.
  const outside = await browser.newContext(test.info().project.use)
  const outsidePage = await outside.newPage()
  await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP') // an account nothing else changes
  expect((await api(outsidePage, 'GET', `/photos/${photo.id}`)).status).toBe(404)
  expect((await api(outsidePage, 'GET', `/jobs/${visit.id}/photos`)).status).toBe(404)
  await outside.close()
  // The office has no business on the technician's endpoints.
  expect((await api(page, 'GET', `/my/jobs/${visit.id}/photos`)).status).toBe(403)
  await page.goto(`/today/${visit.id}`)
  await expect(page).not.toHaveURL(/\/today\//)
  await t.context.close()
})

test('finishing twice, or a visit scheduled for another day, is refused in words and nothing changes', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { me, today, job } = await setup(page, tag)
  const later = await job({ technician_id: me.id, scheduled_date: addDays(today, 3) })
  const t = await technicianPage(browser)
  await t.page.goto(`/today/${later.id}`) // not in today's list, but reachable by its address
  await main(t.page).getByRole('button', { name: 'Mark this visit as done' }).click()
  await main(t.page).getByRole('button', { name: 'Yes, it is done' }).click()
  await expect(main(t.page).getByRole('alert')).toContainText('This job is scheduled for a later date.')
  expect((await api(page, 'GET', `/jobs/${later.id}`)).json.status).toBe('scheduled')

  const now = await job({ technician_id: me.id, scheduled_date: today })
  await made(api(t.page, 'POST', `/my/jobs/${now.id}/complete`, { notes: 'first' }), 200)
  expect((await api(t.page, 'POST', `/my/jobs/${now.id}/complete`, { notes: 'second' })).status).toBe(409)
  expect((await api(page, 'GET', `/jobs/${now.id}`)).json.completion_notes).toBe('first') // the first note stands
  await t.context.close()
})
