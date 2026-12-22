import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, api, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const photoBox = (page: Page) => page.getByTestId('photo-input')

async function setup(page: Page, tag: string) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone(), address: `7 ${tag} Road`, area: 'Bopal' }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string; name: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  await made(api(page, 'PATCH', `/users/${me.id}/pay`, { job_cut: '150.00' }), 200)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const job = (over: Record<string, unknown>) => made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '400' }], technician_id: me.id, scheduled_date: today, ...over }), 201)
  return { service, customer, me, today, job }
}

/** The technician (on their own phone) takes a picture and, optionally, finishes the visit. */
async function technicianWorks(browser: Browser, jobId: number, finish?: { notes: string }) {
  const context = await browser.newContext(test.info().project.use)
  const page = await context.newPage()
  await signIn(page, 'T')
  await page.goto(`/today/${jobId}`)
  await expect(photoBox(page)).toBeAttached()
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const context = canvas.getContext('2d')!
    context.fillStyle = '#4a7'
    context.fillRect(0, 0, 640, 480)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.8))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'p.jpg', { type: 'image/jpeg' }))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photo-input"]')!
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
  if (finish) await made(api(page, 'POST', `/my/jobs/${jobId}/complete`, finish), 200)
  await context.close()
}

test('the office sees the technician\'s photo, adds its own, opens one full size, and deletes one for good', async ({ page, browser, context }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, job } = await setup(page, tag)
  const visit = await job({})
  await technicianWorks(browser, visit.id)

  await page.goto(`/jobs/${visit.id}`)
  await expect(main(page).getByRole('img', { name: 'Photo 1' })).toBeVisible()
  await expect(main(page).getByText(`Added by ${(await api(page, 'GET', '/users')).json.find((u: { id: number }) => u.id === me.id).name}`)).toBeVisible()

  // The office adds one of its own.
  await expect(photoBox(page)).toBeAttached()
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 240
    canvas.getContext('2d')!.fillRect(0, 0, 320, 240)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.8))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'office.jpg', { type: 'image/jpeg' }))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photo-input"]')!
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(main(page).getByRole('img')).toHaveCount(2)
  const stored = (await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as { id: number; uploaded_by_name: string }[]
  expect(stored).toHaveLength(2)

  // Opening one full size: a real picture from the real server, in a new tab.
  const [popup] = await Promise.all([context.waitForEvent('page'), main(page).getByRole('link', { name: 'Open photo 1 full size' }).click()])
  await expect(popup).toHaveURL(new RegExp(`/api/photos/${stored[0]!.id}$`))
  const shown = await page.request.get(`/api/photos/${stored[0]!.id}`)
  expect(shown.status()).toBe(200)
  expect(shown.headers()['content-type']).toBe('image/jpeg')
  expect(shown.headers()['cache-control']).toContain('no-store')
  await popup.close()

  // Deleting one, for good: the question comes first, and the photo and its file are gone afterwards.
  await main(page).getByRole('button', { name: 'Delete photo 1' }).click()
  await main(page).getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(main(page).getByRole('group', { name: /Confirm deleting/ })).toHaveCount(0) // the server has answered and the question has closed
  await expect(main(page).getByRole('img')).toHaveCount(1)
  expect(((await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as unknown[]).length).toBe(1)
  expect((await page.request.get(`/api/photos/${stored[0]!.id}`)).status()).toBe(404)
})

test('the service report is the server\'s page for the customer: what was treated and the warranty, the note as plain text, and never a price, the technician or their pay', async ({ page, browser, context }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, today, job } = await setup(page, tag)
  const visit = await job({})
  // Not finished yet: no report on the screen, and the server refuses one.
  await page.goto(`/jobs/${visit.id}`)
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(main(page).getByRole('link', { name: /service report/i })).toHaveCount(0)
  expect((await api(page, 'GET', `/jobs/${visit.id}/report`)).status).toBe(409)

  await technicianWorks(browser, visit.id, { notes: `Treated ${tag} <script>window.__pwned=1</script>` })
  await page.goto(`/jobs/${visit.id}`)
  const card = main(page).getByRole('region', { name: 'Service report for the customer' })
  await expect(card).toContainText("The technician's note is shown on it exactly as written")
  const [popup] = await Promise.all([context.waitForEvent('page'), card.getByRole('link', { name: /Open the service report/ }).click()])
  await expect(popup).toHaveURL(new RegExp(`/api/jobs/${visit.id}/report$`))
  await expect(popup.getByRole('heading', { name: 'SERVICE REPORT' })).toBeVisible()
  const text = await popup.locator('body').innerText()
  expect(text).toContain(`Cust ${tag}`)
  expect(text).toContain(`Svc ${tag}`)
  expect(text).toContain('400.00') // the area
  expect(text).toMatch(/\d{4}/) // the warranty end date is there
  expect(text).toContain(`Treated ${tag} <script>window.__pwned=1</script>`) // the note, as plain text
  expect(await popup.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  // Nothing the customer must not see.
  const team = (await api(page, 'GET', '/users')).json as { id: number; name: string }[]
  expect(text).not.toContain(team.find((u) => u.id === me.id)!.name) // the technician
  expect(text).not.toMatch(/₹|1,000|1000\.00|150\.00|rate|price|pay/i) // prices, rate, pay
  await popup.close()

  const raw = await page.request.get(`/api/jobs/${visit.id}/report`)
  expect(raw.headers()['content-type']).toContain('text/html')
  expect(raw.headers()['content-security-policy']).toContain("default-src 'none'")
  expect(raw.headers()['cache-control']).toContain('no-store')
  expect(await raw.text()).not.toContain('<script>window.__pwned') // escaped, not live
  void today
})

test('another business sees none of it, and a technician cannot delete a photo or read a report', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { job } = await setup(page, tag)
  const visit = await job({})
  await technicianWorks(browser, visit.id, { notes: 'done' })
  const photo = ((await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as { id: number }[])[0]!

  const outside = await browser.newContext(test.info().project.use)
  const outsidePage = await outside.newPage()
  await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP')
  for (const [method, path] of [['GET', `/jobs/${visit.id}/photos`], ['GET', `/jobs/${visit.id}/report`], ['DELETE', `/photos/${photo.id}`], ['GET', `/photos/${photo.id}`]] as const) {
    expect((await api(outsidePage, method, path)).status, `${method} ${path}`).toBe(404)
  }
  await outsidePage.goto(`/jobs/${visit.id}`)
  await expect(main(outsidePage).getByRole('heading', { name: 'Job not found' })).toBeVisible()
  await outside.close()

  const tech = await browser.newContext(test.info().project.use)
  const techPage = await tech.newPage()
  await signIn(techPage, 'T')
  expect((await api(techPage, 'DELETE', `/photos/${photo.id}`)).status).toBe(403)
  expect((await api(techPage, 'GET', `/jobs/${visit.id}/report`)).status).toBe(403)
  expect((await api(techPage, 'GET', `/jobs/${visit.id}/photos`)).status).toBe(403)
  await tech.close()
  expect(((await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as unknown[]).length).toBe(1) // all of that changed nothing
})

test('staff can see, delete and open the report, like the owner', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { job } = await setup(page, tag)
  const visit = await job({})
  await technicianWorks(browser, visit.id, { notes: 'done' })
  const staff = await browser.newContext(test.info().project.use)
  const staffPage = await staff.newPage()
  await signIn(staffPage, 'S')
  await staffPage.goto(`/jobs/${visit.id}`)
  await expect(main(staffPage).getByRole('link', { name: /Open the service report/ })).toBeVisible()
  await main(staffPage).getByRole('button', { name: 'Delete photo 1' }).click()
  await main(staffPage).getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(main(staffPage).getByText('No photos yet.', { exact: false })).toBeVisible()
  expect(((await api(page, 'GET', `/jobs/${visit.id}/photos`)).json as unknown[]).length).toBe(0)
  await staff.close()
})
