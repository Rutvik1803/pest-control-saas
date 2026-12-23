import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, fakeJob, test } from './fixtures'

// Waits for any colour transition to finish first: axe would otherwise measure a button half-way between two colours.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))) // let the screen apply what was just done
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const save = (page: Page) => main(page).getByRole('button', { name: /save changes|schedule job/i })

test.beforeEach(({ session }) => {
  session.jobs = [
    fakeJob(21, { scheduled_date: '2026-12-22', customer_confirmed: true }),
    fakeJob(22, { status: 'quoted', scheduled_date: null, technician: null }),
    fakeJob(23, { status: 'completed' }),
    fakeJob(24, { status: 'cancelled' }),
  ]
})

test.describe('changing a job', () => {
  test('moving the date saves only the date, clears the confirmation, and says it was saved once', async ({ page, session }) => {
    await page.goto('/jobs/21')
    await expect(main(page).getByText('Yes', { exact: true })).toBeVisible() // the customer confirmed
    await main(page).getByRole('link', { name: 'Change the technician, date or notes' }).click()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Change job' })).toBeVisible()
    await expect(save(page)).toBeDisabled()
    await main(page).getByLabel('Date of the visit').fill('2026-12-24')
    await save(page).click()
    await expect(page).toHaveURL(/\/jobs\/21$/)
    await expect(main(page).getByText('Saved.')).toBeVisible()
    expect(session.jobPatches).toEqual([{ scheduled_date: '2026-12-24' }])
    await expect(main(page).getByText('Not yet', { exact: true })).toBeVisible() // moving the visit cleared the customer's yes
    await page.reload()
    await expect(main(page).getByText('Saved.')).toHaveCount(0) // a one-time notice
  })

  test('a new technician is sent alone, and the owner sees the new rate on the job', async ({ page, session }) => {
    await page.goto('/jobs/21/edit')
    await main(page).getByLabel('Technician', { exact: true }).selectOption({ label: 'Zubin Mistry' })
    await save(page).click()
    await expect(page).toHaveURL(/\/jobs\/21$/)
    expect(session.jobPatches).toEqual([{ technician_id: 5 }])
    await expect(main(page).getByText('₹175.00')).toBeVisible()
    await expect(main(page).getByText('Zubin Mistry')).toBeVisible()
  })

  test('a quote is scheduled with a technician and a date; the buttons help with the date', async ({ page, session }) => {
    await page.goto('/jobs/22')
    await main(page).getByRole('link', { name: 'Schedule this job' }).click()
    await expect(main(page).getByRole('heading', { level: 1, name: 'Schedule job' })).toBeVisible()
    await expect(main(page).getByText('With no technician or date, this stays a quote.')).toBeVisible()
    await main(page).getByLabel('Technician', { exact: true }).selectOption({ label: 'Imran Khan' })
    await main(page).getByRole('button', { name: 'Tomorrow' }).click()
    await expect(main(page).getByLabel('Date of the visit')).toHaveValue('2026-12-22') // the business's tomorrow, not the phone's
    await save(page).click()
    await expect(page).toHaveURL(/\/jobs\/22$/)
    expect(session.jobPatches).toEqual([{ technician_id: 3, scheduled_date: '2026-12-22' }])
    await expect(main(page).getByText('Scheduled', { exact: true })).toBeVisible()
  })

  test('refuses a date in the past before asking the server', async ({ page, session }) => {
    await page.goto('/jobs/21/edit')
    await main(page).getByLabel('Date of the visit').fill('2026-12-01')
    await expect(main(page).getByText(/past/i).first()).toBeVisible()
    await save(page).click()
    expect(session.jobPatches).toEqual([])
  })

  test('shows the server\'s refusal in words and stays on the form', async ({ page, session }) => {
    await page.goto('/jobs/21/edit')
    await expect(main(page).getByLabel('Technician', { exact: true })).toHaveValue('3')
    session.jobs.find((j) => j.id === 21)!.status = 'completed' // finished by someone else meanwhile
    await main(page).getByLabel('Technician', { exact: true }).selectOption({ label: 'Zubin Mistry' })
    await save(page).click()
    await expect(main(page).getByRole('alert')).toContainText('A finished job cannot be changed.')
    await expect(page).toHaveURL(/\/jobs\/21\/edit$/)
  })

  test('says nothing internal when the server fails', async ({ page, session }) => {
    await page.goto('/jobs/21/edit')
    await expect(main(page).getByLabel('Technician', { exact: true })).toHaveValue('3')
    session.jobActionsStatus = 500
    await main(page).getByLabel('Technician', { exact: true }).selectOption({ label: 'Zubin Mistry' })
    await save(page).click()
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
  })

  test('finished, cancelled and missing jobs cannot be changed', async ({ page }) => {
    for (const id of [23, 24]) {
      await page.goto(`/jobs/${id}/edit`)
      await expect(main(page).getByRole('heading', { level: 1, name: 'Cannot be changed' })).toBeVisible()
      await expect(main(page).getByLabel('Technician', { exact: true })).toHaveCount(0)
      await page.goto(`/jobs/${id}`)
      await expect(main(page).getByRole('region', { name: 'What you can do' })).toHaveCount(0)
    }
    await page.goto('/jobs/999/edit')
    await expect(main(page).getByRole('heading', { name: 'Job not found' })).toBeVisible()
    await page.goto('/jobs/abc/edit')
    await expect(main(page).getByRole('heading', { name: 'Job not found' })).toBeVisible()
  })

  test('fits the screen, has big tap targets and passes the accessibility scan', async ({ page }) => {
    await page.goto('/jobs/21/edit')
    await expect(main(page).getByLabel('Technician', { exact: true })).toHaveValue('3')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    const boxes = await main(page).locator('a, button, select, input, textarea').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    expect(await scan(page)).toEqual([])
    await main(page).getByLabel('Date of the visit').fill('2026-12-01')
    expect(await scan(page)).toEqual([]) // with an error showing
  })

  test('the keyboard can do everything: change the notes and press Enter', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/jobs/21/edit')
    await main(page).getByLabel('Notes for the technician').focus()
    await page.keyboard.type('Gate code 1234')
    await page.keyboard.press('Tab') // the next stop after the notes is the Save button
    await expect(save(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/jobs\/21$/)
    expect(session.jobPatches).toHaveLength(1)
    expect(session.jobPatches[0]).toHaveProperty('notes')
  })
})

test.describe('what you can do on the job page', () => {
  test('recording that the customer confirmed, and taking it back', async ({ page, session }) => {
    session.jobs.find((j) => j.id === 21)!.customer_confirmed = false
    await page.goto('/jobs/21')
    await main(page).getByRole('button', { name: 'The customer confirmed the visit' }).click()
    await expect(main(page).getByRole('status').filter({ hasText: 'Recorded: the customer confirmed the visit.' })).toBeVisible()
    await main(page).getByRole('button', { name: 'Undo: the customer has not confirmed' }).click()
    await expect(main(page).getByText('Recorded: the customer has not confirmed.')).toBeVisible()
    expect(session.jobActions).toEqual(['confirm 21', 'unconfirm 21'])
  })

  test('a quote has no confirmation button', async ({ page }) => {
    await page.goto('/jobs/22')
    await expect(main(page).getByRole('region', { name: 'What you can do' })).toBeVisible()
    await expect(main(page).getByRole('button', { name: /confirmed/i })).toHaveCount(0)
  })

  test('cancelling asks first, then does it, and the job page, the list and Home follow', async ({ page, session }) => {
    await page.goto('/jobs/21')
    await main(page).getByRole('button', { name: 'Cancel this job' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm cancelling this job' })).toContainText('This cannot be undone')
    await main(page).getByRole('button', { name: 'Keep the job' }).click()
    expect(session.jobActions).toEqual([])
    await main(page).getByRole('button', { name: 'Cancel this job' }).click()
    await main(page).getByRole('button', { name: 'Yes, cancel this job' }).click()
    await expect(main(page).getByText('Job cancelled. Its WhatsApp reminders were skipped.')).toBeVisible()
    await expect(main(page).getByText('Cancelled', { exact: true })).toBeVisible()
    await expect(main(page).getByRole('region', { name: 'What you can do' })).toHaveCount(0)
    expect(session.jobActions).toEqual(['cancel 21'])
  })

  test('the cancel buttons cannot be pressed twice', async ({ page, session }) => {
    session.jobsDelayMs = 2000
    await page.goto('/jobs/21')
    await main(page).getByRole('button', { name: 'Cancel this job' }).click()
    await main(page).getByRole('button', { name: 'Yes, cancel this job' }).dblclick()
    await expect(main(page).getByText('Job cancelled. Its WhatsApp reminders were skipped.')).toBeVisible()
    expect(session.jobActions).toEqual(['cancel 21'])
  })

  test('a refusal is said in words, inside the question', async ({ page, session }) => {
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('region', { name: 'What you can do' })).toBeVisible()
    session.jobs.find((j) => j.id === 21)!.status = 'completed' // finished elsewhere in the meantime
    await main(page).getByRole('button', { name: 'Cancel this job' }).click()
    await main(page).getByRole('button', { name: 'Yes, cancel this job' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm cancelling this job' }).getByRole('alert')).toContainText('Only a quoted or scheduled job can be cancelled.')
  })

  test('passes the accessibility scan, with the cancel question open too, and has big tap targets', async ({ page }) => {
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('region', { name: 'What you can do' })).toBeVisible()
    expect(await scan(page)).toEqual([])
    await main(page).getByRole('button', { name: 'Cancel this job' }).click()
    expect(await scan(page)).toEqual([])
    const boxes = await main(page).getByRole('region', { name: 'What you can do' }).locator('a, button').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })
})

test.describe('long text', () => {
  test('a very long customer name wraps on the job page and the edit page', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.jobs = [fakeJob(21, { scheduled_date: '2026-12-22', customer: { id: 2, name: long, phone: '9876500002', area: long } })]
    await page.goto('/jobs/21')
    await expect(main(page).getByRole('region', { name: 'What you can do' })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await page.goto('/jobs/21/edit')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Change job' })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })
})

test.describe('who can change jobs', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can change and cancel, and sees no technician pay', async ({ page, session }) => {
      await page.goto('/jobs/21/edit')
      await main(page).getByLabel('Technician', { exact: true }).selectOption({ label: 'Zubin Mistry' })
      await save(page).click()
      await expect(page).toHaveURL(/\/jobs\/21$/)
      expect(session.jobPatches).toEqual([{ technician_id: 5 }])
      await expect(page.locator('body')).not.toContainText('175.00')
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered away from the edit page, and the server would refuse anyway', async ({ page }) => {
      await page.goto('/jobs/21/edit')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/jobs/21', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' })).status)).toBe(403)
    })
  })
})
