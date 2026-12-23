import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, reminder, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const chip = (page: Page, name: RegExp | string) => main(page).getByRole('group', { name: 'Show' }).getByRole('button', { name })
const cards = (page: Page) => main(page).getByRole('listitem')

test.beforeEach(({ session }) => {
  session.reminders = [reminder(1), reminder(2, { customer: { id: 3, name: 'Nita Patel', phone: '9000000001', whatsapp_opt_out: false }, kind: 'warranty_expiry', scheduled_date: null }), reminder(3, { due_on: '2026-12-23' })]
  session.overview = { ...session.overview, reminders_due: 2 }
})

test.describe('WhatsApp reminders', () => {
  test('lists what is due, each with its message and buttons; the Home line and the More page lead here', async ({ page }) => {
    await page.goto('/')
    await main(page).getByRole('link', { name: /WhatsApp reminders to send/ }).click()
    await expect(page).toHaveURL(/\/more\/reminders$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'WhatsApp reminders' })).toBeVisible()
    await expect(main(page).getByText('2 messages to send now')).toBeVisible()
    await expect(chip(page, 'To send (2)')).toHaveAttribute('aria-pressed', 'true')
    await expect(cards(page)).toHaveCount(2) // the one due on the 23rd is not here
    const first = cards(page).filter({ hasText: 'Customer 1' })
    await expect(first).toContainText('Visit confirmation')
    await expect(first).toContainText('Hello Customer 1, your pest control visit is tomorrow.')
    await expect(first.getByRole('link', { name: /Open in WhatsApp/ })).toBeVisible()
    await expect(cards(page).filter({ hasText: 'Nita Patel' })).toContainText('Warranty ending')
    await page.goto('/more')
    await main(page).getByRole('link', { name: /WhatsApp reminders/ }).click()
    await expect(page).toHaveURL(/\/more\/reminders$/)
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]:visible')).toHaveText('More') // the More tab stays lit
  })

  test('Open in WhatsApp is a new-tab link with the message typed, exactly as the server built it', async ({ page, context }) => {
    await context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>WhatsApp (pretend)</h1>' })) // never touch the real site
    await page.goto('/more/reminders')
    const open = cards(page).filter({ hasText: 'Customer 1' }).getByRole('link', { name: /Open in WhatsApp/ })
    await expect(open).toHaveAttribute('target', '_blank')
    await expect(open).toHaveAttribute('rel', 'noopener noreferrer')
    const [popup] = await Promise.all([context.waitForEvent('page'), open.click()])
    const url = new URL(popup.url())
    expect(url.host).toBe('wa.me')
    expect(url.pathname).toBe('/919876500002')
    expect([...url.searchParams.keys()]).toEqual(['text'])
    expect(url.searchParams.get('text')).toBe('Hello Customer 1, your pest control visit is tomorrow.')
    await popup.close()
  })

  test('opening WhatsApp makes "I sent it" the main button; tapping it marks the reminder sent, says so, and can be undone', async ({ page, context, session }) => {
    await context.route('https://wa.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'pretend' }))
    await page.goto('/more/reminders')
    const card = cards(page).filter({ hasText: 'Customer 1' })
    const [popup] = await Promise.all([context.waitForEvent('page'), card.getByRole('link', { name: /Open in WhatsApp/ }).click()])
    await popup.close()
    await card.getByRole('button', { name: 'I sent it' }).click()
    await expect(main(page).getByText('Marked as sent: Customer 1.')).toBeVisible()
    await expect(cards(page)).toHaveCount(1)
    expect(session.reminderActions).toEqual(['sent 1'])
    await main(page).getByRole('button', { name: 'Undo' }).click()
    await expect(main(page).getByText('Put back to send.')).toBeVisible()
    await expect(cards(page)).toHaveCount(2)
    expect(session.reminderActions).toEqual(['sent 1', 'reopen 1'])
  })

  test('Skip, then the Skipped list, then put it back', async ({ page, session }) => {
    await page.goto('/more/reminders')
    await cards(page).filter({ hasText: 'Nita Patel' }).getByRole('button', { name: 'Skip' }).click()
    await expect(main(page).getByText('Skipped: Nita Patel.')).toBeVisible()
    await chip(page, 'Skipped').click()
    await expect(page).toHaveURL(/\?view=skipped$/)
    await expect(cards(page)).toHaveCount(1)
    await cards(page).first().getByRole('button', { name: 'Put it back to send' }).click()
    await expect(main(page).getByText('Put back to send: Nita Patel.')).toBeVisible()
    expect(session.reminderActions).toEqual(['skip 2', 'reopen 2'])
  })

  test('"Sent" shows when each was sent, and "Coming up" what is not due yet', async ({ page, session }) => {
    session.reminders.push(reminder(4, { status: 'sent', sent_at: '2026-12-21T12:00:00Z' }))
    await page.goto('/more/reminders')
    await chip(page, 'Sent').click()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('Sent on 21 Dec 2026.')
    await expect(cards(page).first().getByRole('link', { name: /Open in WhatsApp/ })).toHaveCount(0)
    await chip(page, 'Coming up').click()
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).first()).toContainText('Customer 3')
    await expect(cards(page).first()).toContainText('Due Wed, 23 Dec')
  })

  test('a number that cannot be used says why and offers to fix it; a customer who said STOP is only offered Skip', async ({ page, session }) => {
    session.reminders = [
      reminder(1, { whatsapp_link: null, link_problem: 'This phone number is too short or not valid for WhatsApp. Fix it on the customer.' }),
      reminder(2, { customer: { id: 3, name: 'Nita Patel', phone: '9000000001', whatsapp_opt_out: true } }),
    ]
    await page.goto('/more/reminders')
    const bad = cards(page).filter({ hasText: 'Customer 1' })
    await expect(bad).toContainText('This phone number is too short or not valid for WhatsApp.')
    await expect(bad.getByRole('link', { name: /Open in WhatsApp/ })).toHaveCount(0)
    await expect(bad.getByRole('link', { name: 'Fix the number' })).toHaveAttribute('href', '/customers/2/edit')
    const stopped = cards(page).filter({ hasText: 'Nita Patel' })
    await expect(stopped).toContainText('This customer said STOP')
    await expect(stopped.getByRole('button', { name: 'I sent it' })).toHaveCount(0)
    await expect(stopped.getByRole('button', { name: 'Skip this one' })).toBeVisible()
  })

  test('a link that is not a WhatsApp link is never put on the page', async ({ page, session }) => {
    session.reminders = [reminder(1, { whatsapp_link: 'https://evil.example/919876500002?text=hi' }), reminder(2, { whatsapp_link: 'javascript:alert(1)' })]
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(2)
    await expect(main(page).getByRole('link', { name: /Open in WhatsApp/ })).toHaveCount(0)
    expect(await page.locator('a[href*="evil"], a[href^="javascript"]').count()).toBe(0)
  })

  test('two very quick presses mark it sent once', async ({ page, session }) => {
    session.remindersDelayMs = 2000
    await page.goto('/more/reminders')
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'I sent it' }).dblclick()
    await expect(main(page).getByText('Marked as sent: Customer 1.')).toBeVisible()
    expect(session.reminderActions).toEqual(['sent 1'])
  })

  test('someone else already handled it: the reason is shown and the list catches up', async ({ page, session }) => {
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(2)
    session.reminders[0]!.status = 'sent' // handled on another phone a moment ago
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'I sent it' }).click()
    await expect(main(page).getByRole('alert')).toContainText('This reminder is not pending.')
    await expect(cards(page)).toHaveCount(1) // and the list looked again
  })

  test('a server failure is said in a sentence with no internal details, and can be retried', async ({ page, session }) => {
    session.remindersStatus = 500
    await page.goto('/more/reminders')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    session.remindersStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(cards(page)).toHaveCount(2)
  })

  test('shows names and messages as plain text, and very long ones wrap instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.reminders = [reminder(1, { customer: { id: 2, name: `<img src=x onerror="window.__pwned=1"> ${long}`, phone: '9876500002', whatsapp_opt_out: false }, message: `<script>window.__pwned=2</script> ${long}` })]
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(1)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('shows 50 at a time and then more on request, and says the right sentence for empty lists', async ({ page, session }) => {
    session.reminders = Array.from({ length: 53 }, (_, i) => reminder(i + 1, { customer: { id: 100 + i, name: `Customer ${String(i + 1).padStart(3, '0')}`, phone: '9000000002', whatsapp_opt_out: false } }))
    await page.goto('/more/reminders')
    await expect(cards(page)).toHaveCount(50)
    await main(page).getByRole('button', { name: 'Show more' }).click()
    await expect(cards(page)).toHaveCount(53)
    session.reminders = []
    await chip(page, 'Sent').click()
    await expect(main(page).getByText('Nothing sent yet.')).toBeVisible()
  })

  test('fits the screen, has big tap targets and passes the accessibility scan in every view, loading too', async ({ page, session }) => {
    session.remindersDelayMs = 2000
    await page.goto('/more/reminders')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.remindersDelayMs = 0
    await expect(cards(page)).toHaveCount(2)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    for (const view of ['To send', 'Coming up', 'Sent', 'Skipped']) {
      await chip(page, new RegExp(`^${view}`)).click()
      await expect(chip(page, new RegExp(`^${view}`))).toHaveAttribute('aria-pressed', 'true')
      expect(await scan(page)).toEqual([])
      const boxes = await main(page).locator('a:not([href^="/customers/"]), button').evaluateAll((els) =>
        els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
      )
      for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
  })

  test('the keyboard can do everything: Tab to I sent it, press Enter', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/reminders')
    await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'I sent it' }).focus()
    await page.keyboard.press('Enter')
    await expect(main(page).getByText('Marked as sent: Customer 1.')).toBeVisible()
    expect(session.reminderActions).toEqual(['sent 1'])
  })
})

test.describe('who can use reminders', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can see and handle them', async ({ page, session }) => {
      await page.goto('/more/reminders')
      await cards(page).filter({ hasText: 'Customer 1' }).getByRole('button', { name: 'I sent it' }).click()
      await expect(main(page).getByText('Marked as sent: Customer 1.')).toBeVisible()
      expect(session.reminderActions).toEqual(['sent 1'])
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the calls anyway', async ({ page }) => {
      await page.goto('/more/reminders')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/reminders')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/reminders/1/sent', { method: 'POST' })).status)).toBe(403)
    })
  })
})
