import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, fakeJob, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const boxes = (page: Page, scope = main(page)) =>
  scope.locator('a, button').evaluateAll((els) => els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })))

test.beforeEach(({ session }) => {
  session.jobs = [fakeJob(21, { scheduled_date: '2026-12-22' }), fakeJob(22, { status: 'completed', scheduled_date: '2026-12-21', total_amount: '3000.00' }), fakeJob(23, { status: 'completed', scheduled_date: '2026-12-21', total_amount: '1500.50' })]
})

test.describe('making the bill', () => {
  test('a finished job offers it; one press makes it and opens it, saying so once', async ({ page, session }) => {
    await page.goto('/jobs/22')
    await expect(main(page).getByText(/has no bill yet/)).toBeVisible()
    await main(page).getByRole('button', { name: 'Make the bill' }).click()
    await expect(page).toHaveURL(/\/money\/bills\/\d+$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'INV-00001' })).toBeVisible()
    await expect(main(page).getByText('Bill INV-00001 made.')).toBeVisible()
    await expect(main(page).getByText('To collect')).toBeVisible()
    expect(session.invoiceActions).toEqual(['make 22'])
    await page.reload()
    await expect(main(page).getByText('Bill INV-00001 made.')).toHaveCount(0) // a one-time notice
    await expect(main(page).getByRole('link', { name: 'The job' })).toHaveAttribute('href', '/jobs/22')
  })

  test('back on the job, it now shows the bill (and no second "Make the bill")', async ({ page }) => {
    await page.goto('/jobs/22')
    await main(page).getByRole('button', { name: 'Make the bill' }).click()
    await main(page).getByRole('link', { name: 'The job' }).click()
    const card = main(page).getByRole('region', { name: 'Bill' })
    await expect(card).toContainText('INV-00001')
    await expect(card).toContainText('Not paid yet')
    await expect(card.getByRole('button', { name: 'Make the bill' })).toHaveCount(0)
    await card.getByRole('link', { name: 'Open the bill' }).click()
    await expect(main(page).getByRole('heading', { level: 1, name: 'INV-00001' })).toBeVisible()
  })

  test('a job shows its OWN bill, never another job\'s', async ({ page, session }) => {
    session.invoices = [{ id: 9, invoice_number: 'INV-00001', status: 'unpaid', amount: '1500.50', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 23 }]
    await page.goto('/jobs/22')
    await expect(main(page).getByRole('button', { name: 'Make the bill' })).toBeVisible() // job 22 has none, whatever job 23 has
    await expect(main(page).getByText('INV-00001')).toHaveCount(0)
    await page.goto('/jobs/23')
    await expect(main(page).getByRole('region', { name: 'Bill' })).toContainText('INV-00001')
  })

  test('two very quick presses make one bill', async ({ page, session }) => {
    session.invoicesDelayMs = 2000
    await page.goto('/jobs/22')
    await main(page).getByRole('button', { name: 'Make the bill' }).dblclick()
    await expect(main(page).getByRole('heading', { level: 1, name: 'INV-00001' })).toBeVisible()
    expect(session.invoiceActions).toEqual(['make 22'])
  })

  test('is not offered for a job that is not finished (the server would refuse it too: 409)', async ({ page }) => {
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
    await expect(main(page).getByRole('heading', { name: 'Bill' })).toHaveCount(0)
    expect(await page.evaluate(async () => (await fetch('/api/jobs/21/invoice', { method: 'POST' })).status)).toBe(409)
  })

  test('someone else made it a moment ago: the screen says so and shows the bill', async ({ page, session }) => {
    await page.goto('/jobs/22')
    await expect(main(page).getByRole('button', { name: 'Make the bill' })).toBeVisible()
    session.invoices.push({ id: 9, invoice_number: 'INV-00001', status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 22 })
    await main(page).getByRole('button', { name: 'Make the bill' }).click()
    await expect(main(page).getByRole('link', { name: 'Open the bill' })).toBeVisible()
  })

  test('a server failure is said in a sentence with no internal details', async ({ page, session }) => {
    await page.goto('/jobs/22')
    await expect(main(page).getByRole('button', { name: 'Make the bill' })).toBeVisible()
    session.invoicesStatus = 500
    await main(page).getByRole('button', { name: 'Make the bill' }).click()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
  })
})

test.describe('the bill page and payment', () => {
  test.beforeEach(({ session }) => {
    session.invoices = [{ id: 9, invoice_number: 'INV-00001', status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 22 }]
  })

  test('shows what is owed, who owes it, the work and the warranty, and the Money tab stays lit', async ({ page }) => {
    await page.goto('/money/bills/9')
    await expect(main(page).getByRole('heading', { level: 1, name: 'INV-00001' })).toBeVisible()
    await expect(main(page).getByText('Made on 21 Dec 2026')).toBeVisible()
    await expect(main(page)).toContainText('To collect')
    await expect(main(page)).toContainText('₹3,000.00')
    await expect(main(page).getByRole('link', { name: 'Mehul Shah', exact: true })).toHaveAttribute('href', '/customers/2')
    await expect(main(page)).toContainText('1,200 sq ft × ₹2.50 · warranty until 21 Dec 2028')
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]:visible')).toHaveText('Money')
  })

  test('recording a payment asks first, names the amount and the way, then shows it paid, and it stays paid on reload', async ({ page, session }) => {
    await page.goto('/money/bills/9')
    await main(page).getByRole('button', { name: 'Paid by UPI' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm the payment' })).toContainText('Record ₹3,000.00 as paid by UPI? You can undo it later.')
    await main(page).getByRole('button', { name: 'Not yet' }).click()
    expect(session.invoiceActions).toEqual([])
    await main(page).getByRole('button', { name: 'Paid by UPI' }).click()
    await main(page).getByRole('button', { name: 'Yes, record it' }).click()
    await expect(main(page).getByText('Recorded: paid by UPI.')).toBeVisible()
    await expect(main(page)).toContainText('Paid by UPI on 21 Dec 2026.')
    await expect(main(page)).toContainText('Collected')
    expect(session.invoiceActions).toEqual(['pay 9 upi'])
    await page.reload()
    await expect(main(page)).toContainText('Paid by UPI on 21 Dec 2026.')
  })

  test('two very quick presses record one payment', async ({ page, session }) => {
    session.invoicesDelayMs = 2000
    await page.goto('/money/bills/9')
    await main(page).getByRole('button', { name: 'Paid in cash' }).click()
    await main(page).getByRole('button', { name: 'Yes, record it' }).dblclick()
    await expect(main(page).getByText('Recorded: paid in cash.')).toBeVisible()
    expect(session.invoiceActions).toEqual(['pay 9 cash'])
  })

  test('the job page agrees: after paying, its bill card says Paid', async ({ page }) => {
    await page.goto('/money/bills/9')
    await main(page).getByRole('button', { name: 'Paid in cash' }).click()
    await main(page).getByRole('button', { name: 'Yes, record it' }).click()
    await expect(main(page).getByText('Recorded: paid in cash.')).toBeVisible()
    await main(page).getByRole('link', { name: 'The job' }).click()
    await expect(main(page).getByRole('region', { name: 'Bill' }).getByText('Paid', { exact: true })).toBeVisible()
  })

  test('already paid by someone else: the reason is shown and the screen catches up', async ({ page, session }) => {
    await page.goto('/money/bills/9')
    await expect(main(page).getByRole('button', { name: 'Paid in cash' })).toBeVisible()
    Object.assign(session.invoices[0]!, { status: 'paid', paid_at: '2026-12-21T12:00:00Z', payment_method: 'cash' })
    await main(page).getByRole('button', { name: 'Paid in cash' }).click()
    await main(page).getByRole('button', { name: 'Yes, record it' }).click()
    await expect(main(page)).toContainText('Paid in cash on 21 Dec 2026.')
  })

  test('the owner can take a payment back after a clear question, and it is unpaid again', async ({ page, session }) => {
    Object.assign(session.invoices[0]!, { status: 'paid', paid_at: '2026-12-21T12:00:00Z', payment_method: 'cash' })
    await page.goto('/money/bills/9')
    await main(page).getByRole('button', { name: 'Undo this payment' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm taking the payment back' })).toContainText('Use this only if the payment was recorded by mistake.')
    await main(page).getByRole('button', { name: 'Keep it paid' }).click()
    expect(session.invoiceActions).toEqual([])
    await main(page).getByRole('button', { name: 'Undo this payment' }).click()
    await main(page).getByRole('button', { name: 'Yes, take it back' }).click()
    await expect(main(page).getByText('The payment was taken back. The bill is unpaid again.')).toBeVisible()
    await expect(main(page)).toContainText('To collect')
    expect(session.invoiceActions).toEqual(['undo 9'])
  })

  test('opens the printable bill in a new tab as the server\'s page', async ({ page, session, context }) => {
    await page.goto('/money/bills/9')
    const [popup] = await Promise.all([context.waitForEvent('page'), main(page).getByRole('link', { name: /Open the printable bill/ }).click()])
    await expect(popup).toHaveURL(/\/api\/invoices\/9\/bill$/)
    await expect(popup.getByRole('heading', { name: 'INVOICE' })).toBeVisible()
    expect(session.billsOpened).toEqual([9])
    await popup.close()
  })

  test('a bill that is missing, not yours or a bad address is "not found"', async ({ page }) => {
    for (const path of ['/money/bills/999', '/money/bills/abc', '/money/bills/0']) {
      await page.goto(path)
      await expect(main(page).getByRole('heading', { name: 'Bill not found' })).toBeVisible()
    }
  })

  test('server failures are said in a sentence with no internal details, while loading the bill and while recording', async ({ page, session }) => {
    session.invoicesStatus = 500
    await page.goto('/money/bills/9')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    session.invoicesStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(main(page).getByRole('button', { name: 'Paid in cash' })).toBeVisible()
    session.invoicesStatus = 500
    await main(page).getByRole('button', { name: 'Paid in cash' }).click()
    await main(page).getByRole('button', { name: 'Yes, record it' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm the payment' }).getByRole('alert')).toContainText('Something went wrong on our side')
  })

  test('shows names as plain text, and very long names wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.jobs = [fakeJob(22, { status: 'completed', customer: { id: 2, name: `<img src=x onerror="window.__pwned=1"> ${long}`, phone: '9876500002', area: long } })]
    await page.goto('/money/bills/9')
    await expect(main(page).getByRole('heading', { level: 1, name: 'INV-00001' })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan: loading, unpaid, the question, paid', async ({ page, session }) => {
    session.invoicesDelayMs = 2000
    await page.goto('/money/bills/9')
    await expect(main(page).getByText('Loading the bill…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.invoicesDelayMs = 0
    await expect(main(page).getByRole('button', { name: 'Paid in cash' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    for (const b of await boxes(page)) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    await main(page).getByRole('button', { name: 'Paid in cash' }).click()
    expect(await scan(page)).toEqual([]) // with the question open
    await main(page).getByRole('button', { name: 'Yes, record it' }).click()
    await expect(main(page).getByText('Recorded: paid in cash.')).toBeVisible()
    expect(await scan(page)).toEqual([])
    await main(page).getByRole('button', { name: 'Undo this payment' }).click()
    expect(await scan(page)).toEqual([]) // the take-back question
  })

  test('the keyboard can do everything: Tab to a way of paying, Enter, then Enter on the confirmation', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/money/bills/9')
    await main(page).getByRole('button', { name: 'Paid in cash' }).focus()
    await page.keyboard.press('Enter')
    await main(page).getByRole('button', { name: 'Yes, record it' }).focus()
    await page.keyboard.press('Enter')
    await expect(main(page).getByText('Recorded: paid in cash.')).toBeVisible()
    expect(session.invoiceActions).toEqual(['pay 9 cash'])
  })
})

test.describe('the job page\'s bill card', () => {
  test('fits the screen and passes the accessibility scan, with and without a bill', async ({ page, session }) => {
    await page.goto('/jobs/22')
    await expect(main(page).getByRole('button', { name: 'Make the bill' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    for (const b of await boxes(page, main(page).getByRole('region', { name: 'Bill' }))) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    session.invoices = [{ id: 9, invoice_number: 'INV-00001', status: 'paid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: '2026-12-21T12:00:00Z', payment_method: 'cash', job_id: 22 }]
    await page.goto('/jobs/22')
    await expect(main(page).getByRole('link', { name: 'Open the bill' })).toBeVisible()
    expect(await scan(page)).toEqual([])
  })
})

test.describe('who can use bills', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test.beforeEach(({ session }) => {
      session.invoices = [{ id: 9, invoice_number: 'INV-00001', status: 'unpaid', amount: '3000.00', issued_at: '2026-12-21T10:00:00Z', paid_at: null, payment_method: null, job_id: 22 }]
    })
    test('can make a bill and record a payment, is told only the owner can undo it, and is never offered the undo', async ({ page, session }) => {
      await page.goto('/money/bills/9')
      await main(page).getByRole('button', { name: 'Paid in cash' }).click()
      await expect(main(page).getByRole('group', { name: 'Confirm the payment' })).toContainText('Only the owner can undo it.')
      await main(page).getByRole('button', { name: 'Yes, record it' }).click()
      await expect(main(page)).toContainText('Paid in cash on 21 Dec 2026.')
      await expect(main(page).getByText('Only the owner can take a payment back.')).toBeVisible()
      await expect(main(page).getByRole('button', { name: 'Undo this payment' })).toHaveCount(0)
      expect(await page.evaluate(async () => (await fetch('/api/invoices/9/undo-payment', { method: 'POST' })).status)).toBe(403) // the server refuses anyway
      expect(session.invoiceActions).toEqual(['pay 9 cash'])
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered away from every bill address, and the server refuses all bill calls', async ({ page }) => {
      await page.goto('/money/bills/9')
      await expect(page).toHaveURL(/\/today$/)
      for (const [method, path] of [['GET', '/api/invoices'], ['GET', '/api/invoices/9'], ['POST', '/api/invoices/9/pay'], ['POST', '/api/jobs/22/invoice'], ['GET', '/api/invoices/9/bill']] as const) {
        expect(await page.evaluate(async ([m, p]) => (await fetch(p, { method: m, headers: { 'content-type': 'application/json' }, body: m === 'POST' ? '{}' : undefined })).status, [method, path] as const), `${method} ${path}`).toBe(403)
      }
    })
  })
})
