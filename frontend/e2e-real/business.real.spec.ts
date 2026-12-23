import { expect, test, type Browser, type Page } from '@playwright/test'

import { api, completeAsTechnician, freshPhone, made, signIn } from './support'

const unique = () => `${test.info().project.name}${Date.now().toString(36)}`
const main = (page: Page) => page.getByRole('main')
const box = (page: Page, name: string) => main(page).getByLabel(name, { exact: true })
const save = (page: Page) => main(page).getByRole('button', { name: 'Save changes' })

type Details = { name: string; phone: string | null; address: string | null; upi_id: string | null; warranty_terms: string | null }

/** Runs a test, then puts this business's details back as they were (other tests share the account). */
async function keepingDetails(page: Page, body: () => Promise<void>) {
  const before: Details = (await api(page, 'GET', '/business')).json
  try {
    await body()
  } finally {
    await api(page, 'PATCH', '/business', before)
  }
}

/** A finished job with a bill, made before the details are changed. */
async function billedJob(page: Page, browser: Browser, tag: string) {
  const technician = (await api(page, 'GET', '/users')).json.find((u: { role: string }) => u.role === 'technician')
  const service = await made(api(page, 'POST', '/services', { name: `Svc ${tag}`, pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 12 }), 201)
  const customer = await made(api(page, 'POST', '/customers', { name: `Cust ${tag}`, phone: freshPhone() }), 201)
  const today: string = (await api(page, 'GET', '/overview')).json.today
  const job = await made(api(page, 'POST', '/jobs', { customer_id: customer.id, lines: [{ service_id: service.id, area_sqft: '100' }], technician_id: technician.id, scheduled_date: today }), 201)
  await completeAsTechnician(browser, job.id)
  // Give the job its pay, so this test does not leave a finished job "with no pay set" in the shared business (the payouts tests count those).
  await made(api(page, 'PATCH', `/payouts/jobs/${job.id}`, { technician_cut: '100.00' }), 200)
  const invoice = await made(api(page, 'POST', `/jobs/${job.id}/invoice`), 201)
  return { job, invoice }
}
const pageText = (page: Page, path: string) => page.evaluate(async (p) => (await fetch(`/api${p}`)).text(), path)

test('saves all five details through the screen; the server holds them exactly, and an older bill and report show them when opened', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    const { job, invoice } = await billedJob(page, browser, tag)
    expect(await pageText(page, `/invoices/${invoice.id}/bill`)).not.toContain(`Care ${tag}`) // before

    await page.goto('/more/business')
    await expect(box(page, 'Business name')).not.toHaveValue('')
    await box(page, 'Business name').fill(`  Care ${tag}  `)
    await box(page, 'Business phone number').fill('+91 98765-43210')
    await box(page, 'Business address').fill(`7 Lane ${tag}\nSatellite, Ahmedabad`)
    await box(page, 'UPI id').fill(`care${tag}@okaxis`.toLowerCase())
    await box(page, 'Warranty terms').fill(`Terms ${tag}: covers the treated area only.`)
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()

    const stored: Details = (await api(page, 'GET', '/business')).json
    expect(stored).toEqual({ name: `Care ${tag}`, phone: '+919876543210', address: `7 Lane ${tag}\nSatellite, Ahmedabad`, upi_id: `care${tag}@okaxis`.toLowerCase(), warranty_terms: `Terms ${tag}: covers the treated area only.` })

    // The bill made BEFORE the change shows the new details when it is opened: bills read them live.
    const bill = await pageText(page, `/invoices/${invoice.id}/bill`)
    for (const expected of [`Care ${tag}`, '+919876543210', `Lane ${tag}`, `care${tag}@okaxis`.toLowerCase(), `Terms ${tag}`]) expect(bill, expected).toContain(expected)
    const report = await pageText(page, `/jobs/${job.id}/report`)
    expect(report).toContain(`Care ${tag}`)
    expect(report).toContain(`Lane ${tag}`)

    await page.reload() // what is saved is what comes back
    await expect(box(page, 'Business name')).toHaveValue(`Care ${tag}`)
    await expect(box(page, 'Business address')).toHaveValue(`7 Lane ${tag}\nSatellite, Ahmedabad`)
  })
})

test('only what changed is sent: a colleague\'s change made while the form was open is not overwritten', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    await made(api(page, 'PATCH', '/business', { phone: '9000000001', address: 'Old address' }), 200)
    await page.goto('/more/business')
    await expect(box(page, 'Business address')).toHaveValue('Old address')
    // While this form is open, a colleague changes the address (a second route to the same record).
    await made(api(page, 'PATCH', '/business', { address: `New address from a colleague ${tag}` }), 200)
    await box(page, 'Business phone number').fill('9000000002')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    const now: Details = (await api(page, 'GET', '/business')).json
    expect(now.phone).toBe('9000000002') // what this person changed
    expect(now.address).toBe(`New address from a colleague ${tag}`) // the colleague's change survived
  })
})

test('emptying a detail clears it on the server and on the bill; the name cannot be cleared by the screen or the server', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    const { invoice } = await billedJob(page, browser, tag)
    await made(api(page, 'PATCH', '/business', { phone: '9000000001', upi_id: `up${tag}@okaxis`.toLowerCase(), warranty_terms: `Terms ${tag}`, address: 'Somewhere' }), 200)
    expect(await pageText(page, `/invoices/${invoice.id}/bill`)).toContain(`Terms ${tag}`)

    await page.goto('/more/business')
    for (const name of ['Business phone number', 'Business address', 'UPI id', 'Warranty terms']) await box(page, name).fill('')
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect((await api(page, 'GET', '/business')).json).toMatchObject({ phone: null, address: null, upi_id: null, warranty_terms: null })
    const bill = await pageText(page, `/invoices/${invoice.id}/bill`)
    expect(bill).not.toContain(`Terms ${tag}`)
    expect(bill).not.toContain('Pay by UPI')

    await box(page, 'Business name').fill('')
    await save(page).click()
    await expect(main(page).getByText('Enter the business name.')).toBeVisible()
    expect((await api(page, 'PATCH', '/business', { name: null })).status).toBe(422) // the server refuses too
    expect((await api(page, 'PATCH', '/business', { name: '   ' })).status).toBe(422)
    expect((await api(page, 'PATCH', '/business', {})).status).toBe(422)
  })
})

test('the server refuses what the screen refuses: a bad phone, a bad UPI id, a long address or terms, a NUL character', async ({ page }) => {
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    for (const [body, label] of [
      [{ phone: '12' }, 'phone'], [{ phone: 'call me' }, 'phone'], [{ upi_id: 'nobank' }, 'upi'], [{ upi_id: 'a@b' }, 'upi'],
      [{ address: 'a'.repeat(301) }, 'address'], [{ warranty_terms: 'w'.repeat(1001) }, 'terms'], [{ name: 'a\u0000b' }, 'name'], [{ name: 'x'.repeat(101) }, 'name'],
    ] as const) {
      const reply = await api(page, 'PATCH', '/business', body)
      expect(reply.status, `${label}: ${JSON.stringify(body).slice(0, 40)}`).toBe(422)
      expect(JSON.stringify(reply.json)).not.toMatch(/Traceback|psycopg|sqlalchemy/i)
    }
    // The screen says the same in words and sends nothing.
    await page.goto('/more/business')
    await box(page, 'UPI id').fill('nobank')
    await box(page, 'Business phone number').fill('12')
    await save(page).click()
    await expect(main(page).getByText('A UPI id looks like name@bank.')).toBeVisible()
    await expect(main(page).getByText(/5 to 15 digits/)).toBeVisible()
  })
})

test('hostile text is kept as plain text on the screen, escaped on the printed bill, and never runs', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    const { invoice } = await billedJob(page, browser, tag)
    const hostile = `<script>window.__pwned=1</script>&"'${tag}`
    await page.goto('/more/business')
    await box(page, 'Business name').fill(`<img src=x onerror=window.__pwned=1> ${tag}`)
    await box(page, 'Warranty terms').fill(hostile)
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    await expect(box(page, 'Warranty terms')).toHaveValue(hostile)
    expect(await page.locator('main img').count()).toBe(0)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    const bill = await pageText(page, `/invoices/${invoice.id}/bill`)
    expect(bill).not.toContain('<script>window.__pwned=1</script>')
    expect(bill).not.toContain('<img src=x onerror')
    expect(bill).toContain('&lt;script&gt;window.__pwned=1&lt;/script&gt;') // escaped, so it is only text
  })
})

test('the business name in the WhatsApp messages follows the change', async ({ page }) => {
  const tag = unique()
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    await page.goto('/more/business')
    await box(page, 'Business name').fill(`Care ${tag}`)
    await save(page).click()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    const settings = (await api(page, 'GET', '/reminders/settings')).json
    expect(settings.confirmation_preview).toContain(`this is Care ${tag}.`)
    await page.goto('/more/reminders/settings') // and the screen that shows the preview reads the new name, not an old copy
    await expect(main(page)).toContainText(`this is Care ${tag}.`)
  })
})

test('staff can read the details and not change them; a technician is refused; another business has its own', async ({ page, browser }) => {
  const tag = unique()
  await signIn(page, 'B')
  await keepingDetails(page, async () => {
    await made(api(page, 'PATCH', '/business', { name: `Care ${tag}` }), 200)
    const base = `http://localhost:${process.env['E2E_PORT'] ?? 5173}`

    const staffCtx = await browser.newContext({ baseURL: base })
    const staff = await staffCtx.newPage()
    await signIn(staff, 'S')
    await staff.goto('/more/business')
    await expect(box(staff, 'Business name')).toHaveValue(`Care ${tag}`)
    await expect(box(staff, 'Business name')).toHaveAttribute('readonly', '')
    await expect(save(staff)).toHaveCount(0)
    expect((await api(staff, 'PATCH', '/business', { name: 'Hijacked' })).status).toBe(403)
    await staffCtx.close()

    const techCtx = await browser.newContext({ baseURL: base })
    const tech = await techCtx.newPage()
    await signIn(tech, 'T')
    await tech.goto('/more/business')
    await expect(tech).toHaveURL(/\/today$/)
    expect((await api(tech, 'GET', '/business')).status).toBe(403)
    await techCtx.close()

    const who = test.info().project.name === 'phone' ? 'D_PHONE' : 'D_DESKTOP'
    const outsiderCtx = await browser.newContext({ baseURL: base })
    const outsider = await outsiderCtx.newPage()
    await signIn(outsider, who)
    const theirs: Details = (await api(outsider, 'GET', '/business')).json
    expect(theirs.name).not.toBe(`Care ${tag}`) // their own business, not ours
    await outsider.goto('/more/business')
    await expect(box(outsider, 'Business name')).toHaveValue(theirs.name)
    await outsiderCtx.close()
    expect((await api(page, 'GET', '/business')).json.name).toBe(`Care ${tag}`) // unchanged by any of them
  })
})
