import { expect, test, type Browser, type Page } from '@playwright/test'

import { acct, api, completeAsTechnician, freshPhone, made, signIn } from './support'

const main = (page: Page) => page.getByRole('main')
const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const chip = (page: Page, name: RegExp | string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name })
const cards = (page: Page) => main(page).getByRole('listitem')
const search = (page: Page) => main(page).getByLabel('Search by bill number or customer')
/** 1234567.5 written the Indian way, from the exact text the server sent. */
const rupees = (amount: string) => {
  const [whole = '0', fraction = ''] = amount.split('.')
  const head = whole.slice(0, -3)
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${whole.slice(-3)}` : whole
  return `₹${grouped}.${fraction.padEnd(2, '0')}`
}

async function setup(page: Page, tag: string, browser: Browser) {
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24 }), 201)
  const team = (await api(page, 'GET', '/users')).json as { id: number; phone: string }[]
  const me = team.find((u) => u.phone === acct('T').phone)!
  const today: string = (await api(page, 'GET', '/overview')).json.today
  /** A finished job for a new customer called "<name> <tag>". */
  const finished = async (name: string, area = '400') => {
    const customer = await made(api(page, 'POST', '/customers', { name: `${name} ${tag}`, phone: freshPhone(), area: 'Bopal' }), 201)
    const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: area }], technician_id: me.id, scheduled_date: today }), 201)
    await completeAsTechnician(browser, job.id)
    return job as { id: number; total_amount: string }
  }
  return { finished }
}
const overview = async (page: Page) => (await api(page, 'GET', '/overview')).json as { completed_not_invoiced: number; unpaid_invoices: number; unpaid_total: string }

test('the Money page shows exactly what the server counts: the totals, the unpaid bills and the jobs still to bill', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finished } = await setup(page, tag, browser)
  const unpaidJob = await finished('Owes')
  const paidJob = await finished('Paid')
  await finished('Unbilled1')
  await finished('Unbilled2', '800')
  const unpaid = await made(api(page, 'POST', `/jobs/${unpaidJob.id}/invoice`), 201)
  const paid = await made(api(page, 'POST', `/jobs/${paidJob.id}/invoice`), 201)
  await made(api(page, 'POST', `/invoices/${paid.id}/pay`, { payment_method: 'upi' }), 200)
  const home = await overview(page)

  await page.goto('/money')
  await expect(main(page).getByText(`${rupees(home.unpaid_total)} still to collect`)).toBeVisible() // the server's own total, written the Indian way
  await expect(chip(page, `To collect (${home.unpaid_invoices})`)).toBeVisible()
  await expect(chip(page, `To bill (${home.completed_not_invoiced})`)).toBeVisible()
  await search(page).fill(tag)
  await expect(cards(page)).toHaveCount(1) // only "Owes <tag>": the paid one is not owed
  await expect(cards(page).first()).toContainText(unpaid.invoice_number)
  await expect(cards(page).first()).toContainText(`Owes ${tag}`)
  await expect(cards(page).first()).toContainText('₹1,000.00')

  await chip(page, 'Paid').click()
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page).first()).toContainText(paid.invoice_number)
  await expect(cards(page).first()).toContainText('Paid by UPI on')

  await chip(page, /To bill/).click()
  await expect(cards(page).filter({ hasText: tag })).toHaveCount(2)
  const toBill = (await api(page, 'GET', '/jobs?status=completed&invoiced=false&limit=100')).json as { customer: { name: string } }[]
  expect(toBill.filter((j) => j.customer.name.includes(tag))).toHaveLength(2) // the screen and the server agree
  expect(toBill.length).toBe(home.completed_not_invoiced) // and the list agrees with Home's number
})

test('making a bill from the "to bill" list: the bill, the number, the lists and the Home counts all move', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finished } = await setup(page, tag, browser)
  const job = await finished('Billme')
  const before = await overview(page)

  await page.goto('/money?view=bill')
  const card = cards(page).filter({ hasText: `Billme ${tag}` })
  await expect(card).toContainText('₹1,000.00')
  await card.getByRole('button', { name: /Make the bill for/ }).click()
  await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
  const bills = (await api(page, 'GET', `/invoices?job_id=${job.id}`)).json as { invoice_number: string; amount: string; status: string }[]
  expect(bills).toHaveLength(1)
  await expect(main(page).getByText(`Bill ${bills[0]!.invoice_number} made.`)).toBeVisible()
  expect(bills[0]!.amount).toBe(job.total_amount)

  const after = await overview(page)
  expect(after.completed_not_invoiced).toBe(before.completed_not_invoiced - 1)
  expect(after.unpaid_invoices).toBe(before.unpaid_invoices + 1)
  await page.goto('/money?view=bill')
  await expect(cards(page).filter({ hasText: `Billme ${tag}` })).toHaveCount(0) // no longer waiting for a bill
  await page.goto('/money')
  await search(page).fill(`billme ${tag}`.toUpperCase()) // not case sensitive
  await expect(cards(page)).toHaveCount(1)
  await search(page).fill(bills[0]!.invoice_number.toLowerCase()) // by number too
  await expect(cards(page).first()).toContainText(`Billme ${tag}`)
})

test('searching treats what is typed as plain text, and names with markup are shown as text', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finished } = await setup(page, tag, browser)
  const job = await finished(`<b>x</b> <script>window.__pwned=1</script>`)
  await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)
  await page.goto('/money')
  await search(page).fill(tag)
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page).first()).toContainText('<script>window.__pwned=1</script>')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await search(page).fill('%')
  await expect(main(page).getByText('No bills match that search.')).toBeVisible() // a percent sign is just a character
  await search(page).fill("'; DROP TABLE invoices; --")
  await expect(main(page).getByText('No bills match that search.')).toBeVisible()
  expect((await api(page, 'GET', '/invoices?limit=1')).status).toBe(200) // and the table is still there
})

test('another business sees none of it; staff can use Money; a technician is steered away and refused', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const tag = unique()
  await signIn(page, 'B')
  const { finished } = await setup(page, tag, browser)
  const job = await finished('Private')
  const bill = await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)
  const second = await finished('Unbilled')

  const outside = await browser.newContext(test.info().project.use)
  const outsidePage = await outside.newPage()
  await signIn(outsidePage, test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP')
  await outsidePage.goto('/money')
  await search(outsidePage).fill(tag)
  await expect(main(outsidePage).getByText('No bills match that search.')).toBeVisible()
  expect((await api(outsidePage, 'GET', `/invoices?q=${encodeURIComponent(tag)}`)).json).toEqual([])
  const theirsToBill = (await api(outsidePage, 'GET', '/jobs?status=completed&invoiced=false&limit=100')).json as { id: number }[]
  expect(theirsToBill.some((j) => j.id === second.id)).toBe(false) // our unbilled job is not on their list
  await outside.close()

  const staff = await browser.newContext(test.info().project.use)
  const staffPage = await staff.newPage()
  await signIn(staffPage, 'S')
  await staffPage.goto('/money?view=bill')
  await expect(cards(staffPage).filter({ hasText: `Unbilled ${tag}` })).toHaveCount(1)
  await staffPage.getByRole('button', { name: new RegExp(`Make the bill for Unbilled ${tag}`) }).click()
  await expect(staffPage).toHaveURL(/\/money\/bills\/\d+$/)
  await staff.close()

  const tech = await browser.newContext(test.info().project.use)
  const techPage = await tech.newPage()
  await signIn(techPage, 'T')
  await techPage.goto('/money')
  await expect(techPage).toHaveURL(/\/today$/)
  for (const path of ['/invoices?status=unpaid', `/invoices/${bill.id}`, '/jobs?status=completed&invoiced=false']) {
    expect((await api(techPage, 'GET', path)).status, path).toBe(403)
  }
  await tech.close()
})
