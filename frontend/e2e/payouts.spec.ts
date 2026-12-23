import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test, type FakePayJob } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')

const payJob = (id: number, techId: number, over: Partial<FakePayJob> = {}): FakePayJob => ({ job_id: id, technician_id: techId, completed_at: '2026-12-20T10:00:00Z', customer_name: `Customer ${id}`, technician_cut: '150.00', payout_id: null, ...over })

test.beforeEach(({ session }) => {
  session.payJobs = [payJob(11, 3), payJob(12, 3), payJob(13, 3, { technician_cut: '0.00' }), payJob(21, 5, { technician_cut: '175.50' })]
  session.overview = { ...session.overview, technicians_owed_jobs: 4, technicians_owed_total: '475.50' }
})

test.describe('technician pay: who is owed', () => {
  test('lists each technician with what is owed and what was paid, warns about a job with no pay, and opens one', async ({ page }) => {
    await page.goto('/money/payouts')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Technician pay' })).toBeVisible()
    await expect(main(page).getByText('₹475.50 owed in all')).toBeVisible()
    const imran = main(page).getByRole('listitem').filter({ hasText: 'Paid so far' }).filter({ hasText: 'Imran Khan' })
    await expect(imran).toContainText('₹300.00 owed for 3 finished jobs')
    await expect(imran).toContainText('1 job has no pay set (₹0.00)')
    await expect(imran).toContainText('Paid so far ₹0.00 for 0 jobs')
    await main(page).getByRole('link', { name: 'Zubin Mistry' }).click()
    await expect(page).toHaveURL(/\/money\/payouts\/technicians\/5$/)
  })

  test('Home\'s "owed to technicians" and the Money page both lead here (owner only)', async ({ page }) => {
    await page.goto('/')
    await main(page).getByRole('link', { name: /owed to technicians/ }).click()
    await expect(page).toHaveURL(/\/money\/payouts$/)
    await page.goto('/money')
    await main(page).getByRole('link', { name: 'Technician pay' }).click()
    await expect(page).toHaveURL(/\/money\/payouts$/)
  })
})

test.describe('paying a technician', () => {
  test('choose jobs, see the exact total, confirm, and a numbered receipt opens; the lists and Home follow', async ({ page, session }) => {
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Imran Khan' })).toBeVisible()
    await expect(main(page).getByRole('checkbox')).toHaveCount(3)
    await expect(main(page).getByRole('status')).toContainText('₹300.00 for 3 jobs')
    await main(page).getByRole('checkbox', { name: /Customer 13/ }).uncheck() // leave out the job with no pay set
    await expect(main(page).getByRole('status')).toContainText('₹300.00 for 2 jobs')
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm the payment' })).toContainText('Pay Imran Khan ₹300.00 for 2 jobs? This makes a numbered receipt.')
    await main(page).getByRole('button', { name: 'Not yet' }).click()
    expect(session.payoutActions).toEqual([])
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
    await main(page).getByRole('button', { name: 'Yes, pay' }).click()
    await expect(page).toHaveURL(/\/money\/payouts\/\d+$/)
    await expect(main(page).getByText('Paid. Receipt PAY-00001 made.')).toBeVisible()
    await expect(main(page).getByRole('heading', { level: 1, name: 'PAY-00001' })).toBeVisible()
    expect(session.payoutActions).toEqual(['pay 3 11,12 300.00']) // exactly the ticked jobs, with the total the screen showed
    await page.reload()
    await expect(main(page).getByText('Paid. Receipt PAY-00001 made.')).toHaveCount(0) // a one-time notice
    await main(page).getByRole('link', { name: 'Technician pay' }).click()
    await expect(main(page).getByRole('listitem').filter({ hasText: 'Paid so far' }).filter({ hasText: 'Imran Khan' })).toContainText('₹0.00 owed for 1 finished job')
    await expect(main(page).getByRole('link', { name: 'PAY-00001' })).toBeVisible()
  })

  test('two very quick presses pay once', async ({ page, session }) => {
    session.payoutsDelayMs = 2000
    await page.goto('/money/payouts/technicians/5')
    await main(page).getByRole('button', { name: 'Pay ₹175.50' }).click()
    await main(page).getByRole('button', { name: 'Yes, pay' }).dblclick()
    await expect(page).toHaveURL(/\/money\/payouts\/\d+$/)
    expect(session.payoutActions).toHaveLength(1)
  })

  test('with no pay set on a ticked job it warns, and the pay can be corrected on the spot', async ({ page, session }) => {
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByText(/1 ticked job has no pay set \(₹0\.00\)/)).toBeVisible()
    await main(page).getByRole('button', { name: 'Change pay: Customer 13' }).click()
    await main(page).getByLabel('New pay for Customer 13').fill('12.345')
    await expect(main(page).getByText('Use a number up to ₹10,00,000, with at most 2 decimals.')).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Save' })).toBeDisabled()
    await main(page).getByLabel('New pay for Customer 13').fill('200')
    await main(page).getByRole('button', { name: 'Save' }).click()
    await expect(main(page).getByText('No pay set for this job.')).toHaveCount(0)
    await expect(main(page).getByRole('status')).toContainText('₹500.00 for 3 jobs')
    expect(session.payoutActions).toEqual(['correct 13 200.00'])
  })

  test('if the jobs changed meanwhile, the server\'s reason is shown, the question closes and the list catches up', async ({ page, session }) => {
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByRole('checkbox')).toHaveCount(3)
    session.payJobs[0]!.payout_id = 99 // paid out by someone else a moment ago
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
    await main(page).getByRole('button', { name: 'Yes, pay' }).click()
    await expect(main(page).getByRole('alert')).toContainText('Nothing was changed.')
    await expect(main(page).getByRole('checkbox')).toHaveCount(2)
  })

  test('a changed amount is refused by the server\'s own total check', async ({ page, session }) => {
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByRole('checkbox')).toHaveCount(3)
    session.payJobs[1]!.technician_cut = '175.00' // corrected elsewhere after this screen loaded
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
    await main(page).getByRole('button', { name: 'Yes, pay' }).click()
    await expect(main(page).getByRole('alert')).toContainText('add up to a different amount than expected. Nothing was changed.')
    await expect(main(page).getByRole('status')).toContainText('₹325.00 for 3 jobs') // and the screen now shows the real total
  })

  test('says nothing is owed when nothing is waiting, and a bad or foreign technician is "not found"', async ({ page, session }) => {
    session.payJobs = []
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByText('Nothing to pay. Finished jobs appear here until they are paid.')).toBeVisible()
    for (const path of ['/money/payouts/technicians/99', '/money/payouts/technicians/abc', '/money/payouts/technicians/0']) {
      await page.goto(path)
      await expect(main(page).getByRole('heading', { name: 'Technician not found' })).toBeVisible()
    }
  })

  test('a server failure is said in a sentence with no internal details', async ({ page, session }) => {
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByRole('checkbox')).toHaveCount(3)
    session.payoutsStatus = 500
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
    await main(page).getByRole('button', { name: 'Yes, pay' }).click()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
  })

  test('shows names as plain text, and very long names wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.payJobs = [payJob(11, 3, { customer_name: `<img src=x onerror="window.__pwned=1"> ${long}` })]
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByRole('checkbox')).toHaveCount(1)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan: the list, the pay panel, the question', async ({ page }) => {
    await page.goto('/money/payouts/technicians/3')
    await expect(main(page).getByRole('checkbox')).toHaveCount(3)
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await main(page).getByRole('button', { name: 'Change pay: Customer 11' }).click()
    expect(await scan(page)).toEqual([]) // with the editor open
    await main(page).getByRole('button', { name: 'Cancel' }).click()
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).click()
    expect(await scan(page)).toEqual([]) // with the question open
    const boxes = await main(page).locator('a, button, input, label').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(24) // a checkbox itself is 24; the row around it is the tap area
    const rows = await main(page).getByRole('checkbox').first().evaluate((el) => Math.round((el.closest('label') as HTMLElement).getBoundingClientRect().height))
    expect(rows).toBeGreaterThanOrEqual(44)
  })

  test('the keyboard can do everything: untick with Space, pay with Enter, confirm with Enter', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/money/payouts/technicians/3')
    await main(page).getByRole('checkbox', { name: /Customer 13/ }).focus()
    await page.keyboard.press('Space')
    await expect(main(page).getByRole('status')).toContainText('₹300.00 for 2 jobs')
    await main(page).getByRole('button', { name: 'Pay ₹300.00' }).focus()
    await page.keyboard.press('Enter')
    await main(page).getByRole('button', { name: 'Yes, pay' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/money\/payouts\/\d+$/)
    expect(session.payoutActions).toEqual(['pay 3 11,12 300.00'])
  })
})

test.describe('a payout receipt', () => {
  test.beforeEach(({ session }) => {
    session.payouts = [{ id: 70, receipt_number: 'PAY-00001', technician_id: 3, paid_at: '2026-12-21T12:00:00Z', voided_at: null, job_ids: [11, 12], amounts: { 11: '150.00', 12: '150.00' } }]
    session.payJobs[0]!.payout_id = 70
    session.payJobs[1]!.payout_id = 70
  })

  test('shows the number, who was paid, the total and each job, and opens the printable receipt in a new tab', async ({ page, session, context }) => {
    await page.goto('/money/payouts/70')
    await expect(main(page).getByRole('heading', { level: 1, name: 'PAY-00001' })).toBeVisible()
    await expect(main(page)).toContainText('Imran Khan')
    await expect(main(page)).toContainText('For 2 jobs. Paid by Asha Patel on 21 Dec 2026.')
    await expect(main(page).getByText('Customer 11')).toBeVisible()
    const [popup] = await Promise.all([context.waitForEvent('page'), main(page).getByRole('link', { name: /Open the printable receipt/ }).click()])
    await expect(popup).toHaveURL(/\/api\/payouts\/70\/receipt$/)
    await expect(popup.getByRole('heading', { name: 'PAYOUT RECEIPT' })).toBeVisible()
    expect(session.receiptsOpened).toEqual([70])
    await popup.close()
  })

  test('voiding asks first, marks it voided, and its jobs are owed again', async ({ page, session }) => {
    await page.goto('/money/payouts/70')
    await main(page).getByRole('button', { name: 'Void this receipt' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm voiding this receipt' })).toContainText('its 2 jobs become owed again')
    await main(page).getByRole('button', { name: 'Keep it' }).click()
    expect(session.payoutActions).toEqual([])
    await main(page).getByRole('button', { name: 'Void this receipt' }).click()
    await main(page).getByRole('button', { name: 'Yes, void it' }).click()
    await expect(main(page).getByText('Receipt PAY-00001 was voided. Its 2 jobs are owed again.')).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Void this receipt' })).toHaveCount(0)
    expect(session.payoutActions).toEqual(['void 70'])
    await page.goto('/money/payouts')
    await expect(main(page).getByRole('listitem').filter({ hasText: 'Paid so far' }).filter({ hasText: 'Imran Khan' })).toContainText('₹300.00 owed for 3 finished jobs') // owed again
    await expect(main(page).getByRole('listitem').filter({ hasText: 'PAY-00001' })).toContainText('Voided')
  })

  test('two very quick presses void once', async ({ page, session }) => {
    session.payoutsDelayMs = 2000
    await page.goto('/money/payouts/70')
    await main(page).getByRole('button', { name: 'Void this receipt' }).click()
    await main(page).getByRole('button', { name: 'Yes, void it' }).dblclick()
    await expect(main(page).getByText(/was voided/)).toBeVisible()
    expect(session.payoutActions).toEqual(['void 70'])
  })

  test('a receipt that is missing, not yours or a bad address is "not found"', async ({ page }) => {
    for (const path of ['/money/payouts/999', '/money/payouts/abc', '/money/payouts/0']) {
      await page.goto(path)
      await expect(main(page).getByRole('heading', { name: 'Receipt not found' })).toBeVisible()
    }
  })

  test('fits the screen, has big tap targets and passes the accessibility scan, paid and voided', async ({ page, session }) => {
    await page.goto('/money/payouts/70')
    await expect(main(page).getByRole('heading', { level: 1, name: 'PAY-00001' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await main(page).getByRole('button', { name: 'Void this receipt' }).click()
    expect(await scan(page)).toEqual([]) // with the question open
    for (const b of await main(page).locator('a, button').evaluateAll((els) => els.map((el) => ({ name: (el.textContent ?? '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })))) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    session.payouts[0]!.voided_at = '2026-12-21T14:00:00Z'
    await page.goto('/money/payouts/70')
    await expect(main(page).getByText('Voided', { exact: true }).first()).toBeVisible()
    expect(await scan(page)).toEqual([])
  })

  test('the receipts list on the pay page opens a receipt, 50 at a time', async ({ page, session }) => {
    session.payouts = Array.from({ length: 53 }, (_, i) => ({ id: 100 + i, receipt_number: `PAY-${String(i + 1).padStart(5, '0')}`, technician_id: 3, paid_at: '2026-12-21T12:00:00Z', voided_at: null, job_ids: [11], amounts: { 11: '150.00' } }))
    await page.goto('/money/payouts')
    await expect(main(page).getByRole('link', { name: /^PAY-/ })).toHaveCount(50)
    await main(page).getByRole('button', { name: 'Show more' }).click()
    await expect(main(page).getByRole('link', { name: /^PAY-/ })).toHaveCount(53)
  })
})

test.describe('who can use technician pay', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('is steered away from every pay address, never offered the link, and the server refuses the calls', async ({ page }) => {
      await page.goto('/money')
      await expect(main(page).getByRole('link', { name: 'Technician pay' })).toHaveCount(0)
      for (const path of ['/money/payouts', '/money/payouts/technicians/3', '/money/payouts/70']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/$/)
      }
      for (const [method, path] of [['GET', '/api/payouts/summary'], ['GET', '/api/payouts/history'], ['POST', '/api/payouts/pay'], ['PATCH', '/api/payouts/jobs/11']] as const) {
        expect(await page.evaluate(async ([m, p]) => (await fetch(p, { method: m, headers: { 'content-type': 'application/json' }, body: m === 'GET' ? undefined : '{}' })).status, [method, path] as const), `${method} ${path}`).toBe(403)
      }
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and cannot see what anyone is paid', async ({ page }) => {
      await page.goto('/money/payouts')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/payouts/summary')).status)).toBe(403)
    })
  })
})
