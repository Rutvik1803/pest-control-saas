import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { DEFAULT_REMINDER_SETTINGS, expect, reminder, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const confirmationBox = (page: Page) => main(page).getByLabel('Message for visit confirmation')
const save = (page: Page) => main(page).getByRole('button', { name: 'Save changes' })

test.describe('reminder wording and timing', () => {
  test('is reached from the reminders page, and shows every message, its timing, a preview and the blanks that can be used', async ({ page }) => {
    await page.goto('/more/reminders')
    await main(page).getByRole('link', { name: 'Wording and timing' }).click()
    await expect(page).toHaveURL(/\/more\/reminders\/settings$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Reminder wording and timing' })).toBeVisible()
    await expect(confirmationBox(page)).toHaveValue(DEFAULT_REMINDER_SETTINGS.confirmation_text)
    await expect(main(page).getByLabel('Days before the warranty ends')).toHaveValue('30')
    await expect(main(page).getByLabel('Days after the visit')).toHaveValue('0')
    await expect(main(page).getByLabel('Added to 10-digit phone numbers')).toHaveValue('91')
    await expect(main(page)).toContainText('{customer_name}')
    await expect(main(page)).toContainText('Hello Ramesh Shah, this is Shah Pest Control.') // the preview, with an example customer
    await expect(save(page)).toBeDisabled()
    await main(page).getByRole('link', { name: 'WhatsApp reminders' }).click()
    await expect(page).toHaveURL(/\/more\/reminders$/)
  })

  test('changing a message and a timing saves only those, shows the new preview, and the reminder list reads with the new wording', async ({ page, session }) => {
    session.reminders = [reminder(1)]
    await page.goto('/more/reminders/settings')
    await confirmationBox(page).fill('નમસ્તે {customer_name}, {business_name} તમારી મુલાકાત {date} ના રોજ કરશે.')
    await main(page).getByLabel('Days after the visit').fill('7')
    await save(page).click()
    await expect(main(page).getByText(/Saved\. The new wording applies to messages shown from now on/)).toBeVisible()
    expect(session.settingsPatches).toEqual([{ confirmation_text: 'નમસ્તે {customer_name}, {business_name} તમારી મુલાકાત {date} ના રોજ કરશે.', followup_days: 7 }])
    await expect(main(page)).toContainText('નમસ્તે Ramesh Shah, Shah Pest Control તમારી મુલાકાત 22 Dec 2026 ના રોજ કરશે.')
    await expect(save(page)).toBeDisabled()
    await page.reload()
    await expect(main(page).getByLabel('Days after the visit')).toHaveValue('7') // really saved
  })

  test('an unknown blank is refused on the screen, naming it and what can be used, and nothing is sent', async ({ page, session }) => {
    await page.goto('/more/reminders/settings')
    await confirmationBox(page).fill('Hello {name}')
    await save(page).click()
    await expect(main(page)).toContainText('Unknown blank: {name}. You can use: {customer_name}')
    expect(session.settingsPatches).toEqual([])
  })

  test('numbers out of range and a blank message are each refused next to their own field', async ({ page, session }) => {
    await page.goto('/more/reminders/settings')
    await confirmationBox(page).fill('   ')
    await main(page).getByLabel('Days before the warranty ends').fill('0')
    await main(page).getByLabel('Days after the bill is made').fill('999')
    await main(page).getByLabel('Added to 10-digit phone numbers').fill('')
    await save(page).click()
    await expect(main(page).getByText('Write the message, or use the built-in wording.')).toBeVisible()
    await expect(main(page).getByText('Use a whole number of days from 1 to 365.')).toBeVisible()
    await expect(main(page).getByText('Use a whole number of days from 0 to 365 (0 is off).')).toBeVisible()
    await expect(main(page).getByText('Use 1 to 3 digits, for example 91 for India.')).toBeVisible()
    expect(session.settingsPatches).toEqual([])
  })

  test('the server\'s own refusal of one field is shown next to that field', async ({ page, session }) => {
    await page.goto('/more/reminders/settings')
    await confirmationBox(page).fill('Hello {customer_name}')
    session.reminderSettings.country_code = '91'
    await main(page).getByLabel('Added to 10-digit phone numbers').fill('91') // valid on the screen
    // Make the screen's check pass but the server refuse: a blank the screen allows list does not know about yet.
    await page.route('**/api/reminders/settings', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback()
      return route.fulfill({ status: 422, json: { detail: [{ loc: ['body', 'confirmation_text'], msg: 'Value error, The server did not like this wording.', type: 'value_error' }] } })
    })
    await save(page).click()
    await expect(main(page).getByText('The server did not like this wording.')).toBeVisible()
    await expect(confirmationBox(page)).toHaveAttribute('aria-invalid', 'true')
  })

  test('"Use the built-in wording" asks first, and then puts the built-in wording back for just that message', async ({ page, session }) => {
    session.reminderSettings.payment_text = 'My own {invoice_number}'
    await page.goto('/more/reminders/settings')
    await main(page).getByRole('button', { name: 'Use the built-in wording for payment reminder' }).click()
    await expect(main(page).getByRole('group', { name: 'Confirm the built-in wording for Payment reminder' })).toBeVisible()
    await main(page).getByRole('button', { name: 'Keep mine' }).click()
    expect(session.settingsPatches).toEqual([])
    await main(page).getByRole('button', { name: 'Use the built-in wording for payment reminder' }).click()
    await main(page).getByRole('button', { name: 'Yes, use the built-in wording' }).click()
    await expect(main(page).getByLabel('Message for payment reminder')).toHaveValue(DEFAULT_REMINDER_SETTINGS.payment_text)
    expect(session.settingsPatches).toEqual([{ payment_text: null }])
  })

  test('two very quick presses save once', async ({ page, session }) => {
    session.remindersDelayMs = 2000
    await page.goto('/more/reminders/settings')
    await expect(confirmationBox(page)).toBeVisible()
    session.remindersDelayMs = 2000
    await main(page).getByLabel('Days after the visit').fill('5')
    await save(page).dblclick()
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect(session.settingsPatches).toHaveLength(1)
  })

  test('a server failure is said in a sentence with no internal details, and can be retried', async ({ page, session }) => {
    session.remindersStatus = 500
    await page.goto('/more/reminders/settings')
    await expect(main(page).getByRole('alert')).toContainText('Something went wrong on our side')
    await expect(page.locator('body')).not.toContainText('pg_hba')
    session.remindersStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(confirmationBox(page)).toBeVisible()
  })

  test('shows hostile wording as plain text, and very long wording wraps instead of running off the screen', async ({ page, session }) => {
    const long = 'Averyveryveryverylongwordwithoutanyspacesatall'.repeat(4)
    session.reminderSettings.confirmation_text = `<img src=x onerror="window.__pwned=1"> ${long}`
    session.reminderSettings.payment_text = '<script>window.__pwned=2</script>'
    await page.goto('/more/reminders/settings')
    await expect(confirmationBox(page)).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
  })

  test('fits the screen, has big tap targets and passes the accessibility scan, loading, filled and with an error', async ({ page, session }) => {
    session.remindersDelayMs = 2000
    await page.goto('/more/reminders/settings')
    await expect(main(page).getByText('Loading…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.remindersDelayMs = 0
    await expect(confirmationBox(page)).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await confirmationBox(page).fill('Hello {oops}')
    await save(page).click()
    expect(await scan(page)).toEqual([]) // with an error showing
    const boxes = await main(page).locator('a, button, input').evaluateAll((els) =>
      els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
    )
    for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  })

  test('the keyboard can do everything: Tab through the fields, type, Tab to Save, Enter', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/reminders/settings')
    await main(page).getByLabel('Added to 10-digit phone numbers').fill('971')
    await page.keyboard.press('Tab')
    await expect(save(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(main(page).getByText(/^Saved\./)).toBeVisible()
    expect(session.settingsPatches).toEqual([{ country_code: '971' }])
  })
})

test.describe('who can use it', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('can read it but not change it, and the server would refuse anyway', async ({ page, session }) => {
      await page.goto('/more/reminders/settings')
      await expect(main(page).getByText('Only the owner can change the wording and timing. You can read them here.')).toBeVisible()
      await expect(confirmationBox(page)).toHaveAttribute('readonly', '')
      await expect(save(page)).toHaveCount(0)
      await expect(main(page).getByRole('button', { name: /built-in wording/ })).toHaveCount(0)
      expect(await page.evaluate(async () => (await fetch('/api/reminders/settings', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"country_code":"1"}' })).status)).toBe(403)
      expect(session.settingsPatches).toEqual([]) // refused before anything was recorded
      expect(session.reminderSettings.country_code).toBe('91') // and nothing changed
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the calls anyway', async ({ page }) => {
      await page.goto('/more/reminders/settings')
      await expect(page).toHaveURL(/\/today$/)
      expect(await page.evaluate(async () => (await fetch('/api/reminders/settings')).status)).toBe(403)
    })
  })
})
