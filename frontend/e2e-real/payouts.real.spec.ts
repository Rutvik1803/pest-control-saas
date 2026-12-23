import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, api, completeAsTechnician, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const cents = (amount: string) => BigInt(amount.replace('.', '')) * (amount.includes('.') ? 1n : 100n)

type Owed = { technician_id: number; name: string; unpaid_jobs: number; unpaid_total: string; paid_jobs: number; paid_total: string; unpaid_jobs_with_no_pay_set: number }

/** Finished jobs for the technician T, with the pay copied into each job at the moment it was made. */
async function setup(page: Page, tag: string, browser: Browser, name = 'Cust') {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string; name: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const finished = async (customerName: string, pay: string) => {
    await made(api(page, 'PATCH', `/users/${me.id}/pay`, { job_cut: pay }), 200) // the pay in force when the job is made is the pay it keeps
    const customer = await made(api(page, 'POST', '/customers', { name: customerName, phone: freshPhone() }), 201)
    const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: me.id, scheduled_date: today }), 201)
    await completeAsTechnician(browser, job.id)
    return job as { id: number }
  }
  void name
  return { me, finished }
}
const owedOf = async (page: Page, technicianId: number) => ((await api(page, 'GET', '/payouts/summary')).json as Owed[]).find((t) => t.technician_id === technicianId)!
const homeOwed = async (page: Page) => (await api(page, 'GET', '/overview')).json as { technicians_owed_total: string; technicians_owed_jobs: number }

test('paying a technician through the screen: the exact total, a numbered receipt, the right jobs, and Home moves by exactly that', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, finished } = await setup(page, tag, browser)
  const before = await owedOf(page, me.id)
  const a = await finished(`Alpha ${tag}`, '150.00')
  const b = await finished(`Bravo ${tag}`, '175.50')
  const c = await finished(`Charlie ${tag}`, '0.00') // the pay was never set
  const after = await owedOf(page, me.id)
  expect(after.unpaid_jobs).toBe(before.unpaid_jobs + 3)
  expect(after.unpaid_jobs_with_no_pay_set).toBe(before.unpaid_jobs_with_no_pay_set + 1)

  // The screen shows exactly what the server says is owed.
  await page.goto('/money/payouts')
  const card = main(page).getByRole('listitem').filter({ hasText: 'Paid so far' }).filter({ hasText: me.name })
  await expect(card).toContainText(`owed for ${after.unpaid_jobs} finished job`)
  await expect(card).toContainText(/jobs? (has|have) no pay set/) // one or several: other tests in this shared business leave jobs with no pay too

  // Pay two of the three (the one with no pay set is corrected first through the screen).
  await card.getByRole('link', { name: me.name }).click()
  await expect(main(page).getByRole('checkbox', { name: new RegExp(`Charlie ${tag}`) })).toBeVisible()
  await main(page).getByRole('button', { name: `Change pay: Charlie ${tag}` }).click()
  await main(page).getByLabel(`New pay for Charlie ${tag}`).fill('200')
  await main(page).getByRole('button', { name: 'Save' }).click()
  await expect(main(page).getByText('No pay set for this job.')).toHaveCount(0)
  expect(((await api(page, 'GET', '/payouts/jobs?technician_id=' + me.id)).json as { job_id: number; technician_cut: string }[]).find((j) => j.job_id === c.id)!.technician_cut).toBe('200.00')

  // Tick only our three, nobody else's jobs from earlier tests.
  await main(page).getByRole('button', { name: 'Tick none' }).click()
  for (const name of ['Alpha', 'Bravo']) await main(page).getByRole('checkbox', { name: new RegExp(`${name} ${tag}`) }).check()
  await expect(main(page).getByRole('status')).toContainText('₹325.50 for 2 jobs') // 150.00 + 175.50, exactly
  const beforePay = await owedOf(page, me.id) // after the correction, just before paying
  const homeBeforePay = await homeOwed(page)
  await main(page).getByRole('button', { name: 'Pay ₹325.50' }).click()
  await main(page).getByRole('button', { name: 'Yes, pay' }).click()
  await expect(page).toHaveURL(/\/money\/payouts\/\d+$/)
  const id = Number(new URL(page.url()).pathname.split('/').pop())
  const receipt = (await api(page, 'GET', `/payouts/${id}`)).json
  await expect(main(page).getByRole('heading', { level: 1, name: receipt.receipt_number })).toBeVisible()
  await expect(main(page).getByText(`Paid. Receipt ${receipt.receipt_number} made.`)).toBeVisible()
  expect(receipt.receipt_number).toMatch(/^PAY-\d{5}$/)
  expect(receipt.total).toBe('325.50')
  expect(receipt.items.map((i: { job_id: number }) => i.job_id).sort()).toEqual([a.id, b.id].sort())
  expect(receipt.voided_at).toBeNull()

  // Only those two are paid; the third is still owed; Home moved by exactly the amount paid.
  const paid = await owedOf(page, me.id)
  expect(paid.unpaid_jobs).toBe(beforePay.unpaid_jobs - 2)
  expect(cents(beforePay.unpaid_total) - cents(paid.unpaid_total)).toBe(cents('325.50')) // exactly the amount paid
  expect(cents(paid.paid_total) - cents(beforePay.paid_total)).toBe(cents('325.50'))
  const homeAfter = await homeOwed(page)
  expect(cents(homeBeforePay.technicians_owed_total) - cents(homeAfter.technicians_owed_total)).toBe(cents('325.50')) // Home moved by exactly that
  // A later change of pay on another job never rewrites a receipt.
  await made(api(page, 'PATCH', `/payouts/jobs/${c.id}`, { technician_cut: '999.00' }), 200)
  expect((await api(page, 'GET', `/payouts/${id}`)).json.total).toBe('325.50')
  // Paying the same jobs again is refused, and changes nothing.
  expect((await api(page, 'POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id, c.id] })).status).toBe(409)
  expect((await owedOf(page, me.id)).unpaid_jobs).toBe(paid.unpaid_jobs)
})

test('the server\'s own checks: all or nothing, a changed total is refused, and a very quick double press pays once', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, finished } = await setup(page, tag, browser)
  const a = await finished(`Alpha ${tag}`, '150.00')
  const b = await finished(`Bravo ${tag}`, '150.00')
  const before = await owedOf(page, me.id)
  expect((await api(page, 'POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id, 999999999] })).status).toBe(409)
  expect((await api(page, 'POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id], expected_total: '1.00' })).status).toBe(409)
  expect((await owedOf(page, me.id)).unpaid_jobs).toBe(before.unpaid_jobs) // nothing changed by either refusal

  const receiptsBefore = ((await api(page, 'GET', `/payouts/history?technician_id=${me.id}&limit=200`)).json as unknown[]).length
  await page.goto(`/money/payouts/technicians/${me.id}`)
  await main(page).getByRole('button', { name: 'Tick none' }).click()
  await main(page).getByRole('checkbox', { name: new RegExp(`Alpha ${tag}`) }).check()
  await main(page).getByRole('checkbox', { name: new RegExp(`Bravo ${tag}`) }).check()
  await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
  await main(page).getByRole('button', { name: 'Yes, pay' }).dblclick()
  await expect(page).toHaveURL(/\/money\/payouts\/\d+$/)
  const receiptsAfter = ((await api(page, 'GET', `/payouts/history?technician_id=${me.id}&limit=200`)).json as unknown[]).length
  expect(receiptsAfter).toBe(receiptsBefore + 1) // one receipt, whatever the number of presses
  expect((await owedOf(page, me.id)).unpaid_jobs).toBe(before.unpaid_jobs - 2)
  void b
})

test('voiding a receipt through the screen: it stays in the list marked void, the jobs are owed again, and Home moves back', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, finished } = await setup(page, tag, browser)
  const a = await finished(`Alpha ${tag}`, '150.00')
  const paid = await made(api(page, 'POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id], expected_total: '150.00' }), 201)
  const owedAfterPay = await owedOf(page, me.id)
  const homeAfterPay = await homeOwed(page)

  await page.goto(`/money/payouts/${paid.payout_id}`)
  await main(page).getByRole('button', { name: 'Void this receipt' }).click()
  await expect(main(page).getByRole('group', { name: 'Confirm voiding this receipt' })).toBeVisible()
  await main(page).getByRole('button', { name: 'Yes, void it' }).click()
  await expect(main(page).getByText(`Receipt ${paid.receipt_number} was voided. Its 1 job is owed again.`)).toBeVisible()
  const voided = (await api(page, 'GET', `/payouts/${paid.payout_id}`)).json
  expect(voided.voided_at).not.toBeNull()
  expect(voided.items).toHaveLength(1) // the receipt itself is kept
  const owedNow = await owedOf(page, me.id)
  expect(owedNow.unpaid_jobs).toBe(owedAfterPay.unpaid_jobs + 1)
  expect(cents((await homeOwed(page)).technicians_owed_total) - cents(homeAfterPay.technicians_owed_total)).toBe(cents('150.00'))
  expect((await api(page, 'POST', `/payouts/${paid.payout_id}/void`)).status).toBe(409) // once only
  await page.goto('/money/payouts')
  await expect(main(page).getByRole('listitem').filter({ hasText: paid.receipt_number })).toContainText('Voided')
})

test('the printable receipt is the server\'s page: the jobs, the total and the technician, VOID when voided, and customer text as plain text', async ({ page, browser, context }) => {
  test.setTimeout(180_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, finished } = await setup(page, tag, browser)
  const a = await finished(`Alpha ${tag} <script>window.__pwned=1</script>`, '150.00')
  const paid = await made(api(page, 'POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id] }), 201)
  await page.goto(`/money/payouts/${paid.payout_id}`)
  await expect(main(page).getByText(`<script>window.__pwned=1</script>`, { exact: false })).toBeVisible() // shown as text on the screen
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()

  const [popup] = await Promise.all([context.waitForEvent('page'), main(page).getByRole('link', { name: /Open the printable receipt/ }).click()])
  await expect(popup).toHaveURL(new RegExp(`/api/payouts/${paid.payout_id}/receipt$`))
  const text = await popup.locator('body').innerText()
  expect(text).toContain(paid.receipt_number)
  expect(text).toContain(me.name)
  expect(text).toContain('₹150.00')
  expect(text).toContain('<script>window.__pwned=1</script>') // as text
  expect(text).not.toMatch(/VOID/)
  expect(await popup.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await popup.close()
  await made(api(page, 'POST', `/payouts/${paid.payout_id}/void`), 200)
  const raw = await page.request.get(`/api/payouts/${paid.payout_id}/receipt`)
  expect(await raw.text()).toMatch(/VOID/)
  expect(raw.headers()['content-security-policy']).toContain("default-src 'none'")
  expect(raw.headers()['cache-control']).toContain('no-store')
})

test('only the owner: staff and technicians are steered away and refused every payout call; another business sees nothing of it', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = unique()
  await signIn(page, 'B')
  const { me, finished } = await setup(page, tag, browser)
  const a = await finished(`Alpha ${tag}`, '150.00')
  const paid = await made(api(page, 'POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id] }), 201)

  for (const who of ['S', 'T'] as const) {
    const context = await browser.newContext(test.info().project.use)
    const other = await context.newPage()
    await signIn(other, who)
    for (const path of ['/money/payouts', `/money/payouts/${paid.payout_id}`, `/money/payouts/technicians/${me.id}`]) {
      await other.goto(path)
      await expect(other, `${who} ${path}`).not.toHaveURL(/\/money\/payouts/)
    }
    for (const [method, path, body] of [['GET', '/payouts/summary'], ['GET', '/payouts/history'], ['GET', `/payouts/${paid.payout_id}`], ['GET', `/payouts/${paid.payout_id}/receipt`], ['POST', `/payouts/${paid.payout_id}/void`], ['POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id] }], ['PATCH', `/payouts/jobs/${a.id}`, { technician_cut: '1.00' }]] as const) {
      expect((await api(other, method, path, body)).status, `${who} ${method} ${path}`).toBe(403)
    }
    await context.close()
  }

  const outside = await browser.newContext(test.info().project.use)
  const outsidePage = await outside.newPage()
  await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP')
  expect(((await api(outsidePage, 'GET', '/payouts/summary')).json as { technician_id: number }[]).some((t) => t.technician_id === me.id)).toBe(false)
  for (const [method, path, body] of [['GET', `/payouts/${paid.payout_id}`], ['GET', `/payouts/${paid.payout_id}/receipt`], ['POST', `/payouts/${paid.payout_id}/void`], ['GET', `/payouts/jobs?technician_id=${me.id}`], ['POST', '/payouts/pay', { technician_id: me.id, job_ids: [a.id] }]] as const) {
    expect((await api(outsidePage, method, path, body)).status, `${method} ${path}`).toBe(404)
  }
  await outsidePage.goto(`/money/payouts/${paid.payout_id}`)
  await expect(main(outsidePage).getByRole('heading', { name: 'Receipt not found' })).toBeVisible()
  await outsidePage.goto(`/money/payouts/technicians/${me.id}`)
  await expect(main(outsidePage).getByRole('heading', { name: 'Technician not found' })).toBeVisible()
  await outside.close()
  expect((await api(page, 'GET', `/payouts/${paid.payout_id}`)).json.voided_at).toBeNull() // all of that changed nothing
})
