import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, api, completeAsTechnician, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`

async function setup(page: Page, tag: string, customerName?: string) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: customerName ?? `Cust ${tag}`, phone: freshPhone(), address: `7 ${tag} Road`, area: 'Bopal' }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string; name: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  await made(api(page, 'PATCH', `/users/${me.id}/pay`, { job_cut: '150.00' }), 200)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  /** A visit done today by the technician: a finished job, ready to be billed. */
  const finishedJob = async (browser: Browser, area = '400') => {
    const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: area }], technician_id: me.id, scheduled_date: today }), 201)
    await completeAsTechnician(browser, job.id)
    return job as { id: number; total_amount: string }
  }
  return { customer, me, finishedJob }
}
const overview = async (page: Page) => (await api(page, 'GET', '/overview')).json as { completed_not_invoiced: number; unpaid_invoices: number; unpaid_total: string }
const cents = (amount: string) => BigInt(amount.replace('.', '')) * (amount.includes('.') ? 1n : 100n)

test('making the bill through the screen: the real number, the real amount, and the Home counts move', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finishedJob } = await setup(page, tag)
  const job = await finishedJob(browser)
  const before = await overview(page)

  await page.goto(`/jobs/${job.id}`)
  await expect(main(page).getByText(/has no bill yet/)).toBeVisible()
  await main(page).getByRole('button', { name: 'Make the bill' }).click()
  await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
  const id = Number(new URL(page.url()).pathname.split('/').pop())
  const bill = (await api(page, 'GET', `/invoices/${id}`)).json
  await expect(main(page).getByRole('heading', { level: 1, name: bill.invoice_number })).toBeVisible()
  await expect(main(page).getByText(`Bill ${bill.invoice_number} made.`)).toBeVisible()
  expect(bill.invoice_number).toMatch(/^INV-\d{5}$/)
  expect(bill.amount).toBe(job.total_amount) // the job's price, copied exactly
  expect(bill.status).toBe('unpaid')
  await expect(main(page)).toContainText('₹1,000.00') // 400 sq ft at 2.50

  // Found again by its job (this is what the job page asks), and the job page shows it.
  expect(((await api(page, 'GET', `/invoices?job_id=${job.id}`)).json as { id: number }[]).map((i) => i.id)).toEqual([id])
  await page.goto(`/jobs/${job.id}`)
  await expect(main(page).getByRole('region', { name: 'Bill' })).toContainText(bill.invoice_number)

  // Home: one fewer finished job without a bill, one more unpaid bill, the money still to collect up by this amount.
  const after = await overview(page)
  expect(after.completed_not_invoiced).toBe(before.completed_not_invoiced - 1)
  expect(after.unpaid_invoices).toBe(before.unpaid_invoices + 1)
  expect(cents(after.unpaid_total) - cents(before.unpaid_total)).toBe(cents(bill.amount))
})

test('bill numbers run one after another, and a very quick double press makes one bill and uses one number', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finishedJob } = await setup(page, tag)
  const first = await finishedJob(browser)
  const second = await finishedJob(browser, '200')
  await page.goto(`/jobs/${first.id}`)
  await main(page).getByRole('button', { name: 'Make the bill' }).dblclick()
  await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
  const firstBill = (await api(page, 'GET', `/invoices?job_id=${first.id}`)).json as { invoice_number: string }[]
  expect(firstBill).toHaveLength(1) // one bill for the job, whatever the number of presses
  await page.goto(`/jobs/${second.id}`)
  await main(page).getByRole('button', { name: 'Make the bill' }).click()
  await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
  const secondBill = ((await api(page, 'GET', `/invoices?job_id=${second.id}`)).json as { invoice_number: string }[])[0]!
  const number = (n: string) => Number(n.replace('INV-', ''))
  expect(number(secondBill.invoice_number)).toBe(number(firstBill[0]!.invoice_number) + 1) // no number was used up by the second press
})

test('recording a payment and taking it back, through the screen, with the Home money moving each time', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finishedJob } = await setup(page, tag)
  const job = await finishedJob(browser)
  const bill = await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)
  const owing = await overview(page)

  await page.goto(`/money/bills/${bill.id}`)
  await main(page).getByRole('button', { name: 'Paid by UPI' }).click()
  await main(page).getByRole('button', { name: 'Yes, record it' }).click()
  await expect(main(page).getByText('Recorded: paid by UPI.')).toBeVisible()
  const paid = (await api(page, 'GET', `/invoices/${bill.id}`)).json
  expect(paid.status).toBe('paid')
  expect(paid.payment_method).toBe('upi')
  expect(paid.paid_at).not.toBeNull()
  const afterPay = await overview(page)
  expect(afterPay.unpaid_invoices).toBe(owing.unpaid_invoices - 1)
  expect(cents(owing.unpaid_total) - cents(afterPay.unpaid_total)).toBe(cents(bill.amount))
  expect((await api(page, 'POST', `/invoices/${bill.id}/pay`, { payment_method: 'cash' })).status).toBe(409) // a second payment is refused
  expect((await api(page, 'GET', `/invoices/${bill.id}`)).json.payment_method).toBe('upi') // and changed nothing

  await main(page).getByRole('button', { name: 'Undo this payment' }).click()
  await main(page).getByRole('button', { name: 'Yes, take it back' }).click()
  await expect(main(page).getByText('The payment was taken back. The bill is unpaid again.')).toBeVisible()
  const back = (await api(page, 'GET', `/invoices/${bill.id}`)).json
  expect(back.status).toBe('unpaid')
  expect(back.payment_method).toBeNull()
  expect(back.paid_at).toBeNull()
  expect((await overview(page)).unpaid_invoices).toBe(owing.unpaid_invoices) // back where it started
})

test('the printable bill is the server\'s page: the work, the total and paid or unpaid, never the technician or their pay, and hostile names as plain text', async ({ page, browser, context }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finishedJob, me } = await setup(page, tag, `Cust ${tag} <script>window.__pwned=1</script>`)
  const job = await finishedJob(browser)
  const bill = await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)
  await page.goto(`/money/bills/${bill.id}`)
  await expect(main(page).getByRole('heading', { level: 1, name: bill.invoice_number })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined() // not run on the bill screen

  const [popup] = await Promise.all([context.waitForEvent('page'), main(page).getByRole('link', { name: /Open the printable bill/ }).click()])
  await expect(popup).toHaveURL(new RegExp(`/api/invoices/${bill.id}/bill$`))
  await expect(popup.getByText('UNPAID')).toBeVisible()
  const text = await popup.locator('body').innerText()
  expect(text).toContain(bill.invoice_number)
  expect(text).toContain(`Svc ${tag}`)
  expect(text).toContain('₹1,000.00')
  expect(text).toContain(`<script>window.__pwned=1</script>`) // shown as text
  expect(await popup.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  const team = (await api(page, 'GET', '/users')).json as { id: number; name: string }[]
  expect(text).not.toContain(team.find((u) => u.id === me.id)!.name)
  expect(text).not.toMatch(/150\.00|echnician/)
  await popup.close()
  const raw = await page.request.get(`/api/invoices/${bill.id}/bill`)
  expect(raw.headers()['content-security-policy']).toContain("default-src 'none'")
  expect(raw.headers()['cache-control']).toContain('no-store')
})

test('staff can make a bill and record a payment but cannot take one back; a technician and another business get nothing', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finishedJob } = await setup(page, tag)
  const job = await finishedJob(browser)

  const staff = await browser.newContext(test.info().project.use)
  const staffPage = await staff.newPage()
  await signIn(staffPage, 'S')
  await staffPage.goto(`/jobs/${job.id}`)
  await main(staffPage).getByRole('button', { name: 'Make the bill' }).click()
  await expect(staffPage).toHaveURL(/\/money\/bills\/\d+$/)
  const id = Number(new URL(staffPage.url()).pathname.split('/').pop())
  await main(staffPage).getByRole('button', { name: 'Paid in cash' }).click()
  await expect(main(staffPage).getByRole('group', { name: 'Confirm the payment' })).toContainText('Only the owner can undo it.')
  await main(staffPage).getByRole('button', { name: 'Yes, record it' }).click()
  await expect(main(staffPage)).toContainText('Only the owner can take a payment back.')
  await expect(main(staffPage).getByRole('button', { name: 'Undo this payment' })).toHaveCount(0)
  expect((await api(staffPage, 'POST', `/invoices/${id}/undo-payment`)).status).toBe(403) // the server refuses whatever the screen offers
  expect((await api(page, 'GET', `/invoices/${id}`)).json.status).toBe('paid')
  await staff.close()

  const tech = await browser.newContext(test.info().project.use)
  const techPage = await tech.newPage()
  await signIn(techPage, 'T')
  for (const [method, path] of [['GET', '/invoices'], ['GET', `/invoices/${id}`], ['POST', `/invoices/${id}/pay`], ['POST', `/jobs/${job.id}/invoice`], ['GET', `/invoices/${id}/bill`]] as const) {
    expect((await api(techPage, method, path, method === 'POST' ? {} : undefined)).status, `${method} ${path}`).toBe(403)
  }
  await techPage.goto(`/money/bills/${id}`)
  await expect(techPage).toHaveURL(/\/today$/)
  await tech.close()

  const outside = await browser.newContext(test.info().project.use)
  const outsidePage = await outside.newPage()
  await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP')
  for (const [method, path] of [['GET', `/invoices/${id}`], ['GET', `/invoices/${id}/bill`], ['POST', `/invoices/${id}/pay`], ['POST', `/invoices/${id}/undo-payment`], ['POST', `/jobs/${job.id}/invoice`]] as const) {
    expect((await api(outsidePage, method, path, method === 'POST' ? { payment_method: 'cash' } : undefined)).status, `${method} ${path}`).toBe(404)
  }
  expect((await api(outsidePage, 'GET', `/invoices?job_id=${job.id}`)).json).toEqual([]) // our job's bill is not findable by them
  await outsidePage.goto(`/money/bills/${id}`)
  await expect(main(outsidePage).getByRole('heading', { name: 'Bill not found' })).toBeVisible()
  await outside.close()
})

test('a job that is not finished cannot be billed, by the screen or the server', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  const { customer, me } = await setup(page, tag)
  const service = await made(api(page, 'POST', '/services', { name: `Svc2 ${tag}`, pest_type: 'other', rate_per_sqft: '1.00', warranty_months: 0 }), 201)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const open = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '10' }], technician_id: me.id, scheduled_date: today }), 201)
  await page.goto(`/jobs/${open.id}`)
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(main(page).getByRole('heading', { name: 'Bill' })).toHaveCount(0)
  expect((await api(page, 'POST', `/jobs/${open.id}/invoice`)).status).toBe(409)
})
