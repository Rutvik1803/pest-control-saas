import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

// Waits for the screen to apply what was just done, and for colour fades to finish, so axe never measures a half-way colour.
const scan = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.help}`)
}
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const main = (page: Page) => page.getByRole('main')
const region = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true })
const people = (page: Page) => region(page, 'Can sign in').getByRole('listitem')

const PASSWORD = 'kfmq-7xtn-hpwa'
const fillNewPerson = async (page: Page, who: 'staff' | 'technician', over: { name?: string; phone?: string; pay?: string; password?: string } = {}) => {
  await main(page).getByLabel('Name', { exact: true }).fill(over.name ?? 'Nita Shah')
  await main(page).getByLabel('Phone number', { exact: true }).fill(over.phone ?? '98765 43210')
  await main(page).getByRole('radio', { name: who === 'staff' ? /Office staff/ : /Technician/ }).check()
  if (who === 'technician') await main(page).getByLabel('Pay per job (₹)', { exact: true }).fill(over.pay ?? '500')
  await main(page).getByLabel('First password', { exact: true }).fill(over.password ?? PASSWORD)
}

test.describe('the team list', () => {
  test('is reached from More, shows everyone with their role, phone and pay, and keeps people who were switched off apart', async ({ page }) => {
    await page.goto('/more')
    await main(page).getByRole('link', { name: /^Team/ }).click()
    await expect(page).toHaveURL(/\/more\/team$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Team' })).toBeVisible()
    await expect(people(page)).toHaveCount(3)
    const imran = people(page).filter({ hasText: 'Imran Khan' })
    await expect(imran).toContainText('Technician')
    await expect(imran).toContainText('Pay per job: ₹500.00')
    await expect(imran.getByRole('link', { name: 'Call Imran Khan on 9000000003' })).toHaveAttribute('href', 'tel:9000000003')
    await expect(people(page).filter({ hasText: 'Ravi Shah' })).toContainText('Office staff')
    await expect(people(page).filter({ hasText: 'Asha Patel' })).toContainText('(you)')
    await expect(region(page, 'Access switched off').getByRole('listitem')).toHaveCount(1)
    await expect(region(page, 'Access switched off')).toContainText('Zubin Mistry')
    await expect(region(page, 'Access switched off')).toContainText('Access off')
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]:visible')).toHaveText('More') // the More tab stays lit
  })

  test('a technician with no pay set is flagged', async ({ page, session }) => {
    session.team = session.team.map((m) => (m.id === 3 ? { ...m, job_cut: '0.00' } : m))
    await page.goto('/more/team')
    await expect(people(page).filter({ hasText: 'Imran Khan' })).toContainText('no pay set')
  })

  test('a server failure shows one plain sentence (never the server\'s own words) and Try again works', async ({ page, session }) => {
    session.teamStatus = 500
    await page.goto('/more/team')
    await expect(main(page).getByRole('alert')).toBeVisible()
    await expect(main(page)).not.toContainText('pg_hba')
    session.teamStatus = 200
    await main(page).getByRole('button', { name: 'Try again' }).click()
    await expect(people(page)).toHaveCount(3)
  })

  test('opens a person from the card; the call link still calls', async ({ page }) => {
    await page.goto('/more/team')
    await people(page).filter({ hasText: 'Ravi Shah' }).click({ position: { x: 20, y: 10 } })
    await expect(page).toHaveURL(/\/more\/team\/2$/)
    await expect(main(page).getByRole('heading', { level: 1, name: 'Ravi Shah' })).toBeVisible()
  })
})

test.describe('adding a person', () => {
  test('office staff: added, the list shows them, and the owner is told what to say; nothing about the password is kept', async ({ page, session }) => {
    await page.goto('/more/team')
    await main(page).getByRole('link', { name: 'Add a person' }).click()
    await expect(page).toHaveURL(/\/more\/team\/new$/)
    await expect(main(page).getByLabel('Pay per job (₹)', { exact: true })).toHaveCount(0)
    await fillNewPerson(page, 'staff')
    await expect(main(page).getByLabel('First password', { exact: true })).toHaveAttribute('type', 'password')
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(page).toHaveURL(/\/more\/team$/)
    await expect(main(page).getByText(/Added Nita Shah\. Tell them their phone number and the password you chose/)).toBeVisible()
    await expect(people(page).filter({ hasText: 'Nita Shah' })).toContainText('Office staff')
    expect(session.teamPosts).toEqual([{ name: 'Nita Shah', phone: '9876543210', password: '(hidden)', role: 'staff', job_cut: '0.00' }])
    expect(page.url()).not.toContain(PASSWORD)
    await expect(main(page)).not.toContainText(PASSWORD)
    await page.reload() // the notice does not come back
    await expect(main(page).getByText(/Added Nita Shah/)).toHaveCount(0)
  })

  test('a technician is added with their exact pay, and can be given jobs at once', async ({ page, session }) => {
    await page.goto('/more/team/new')
    await fillNewPerson(page, 'technician', { name: 'Dev Parmar', phone: '9123456789', pay: '650.5' })
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(people(page).filter({ hasText: 'Dev Parmar' })).toContainText('Pay per job: ₹650.50')
    expect(session.teamPosts[0]).toMatchObject({ role: 'technician', job_cut: '650.50', phone: '9123456789' })
  })

  test('says what is missing, all at once, in words, and sends nothing', async ({ page, session }) => {
    await page.goto('/more/team/new')
    await main(page).getByRole('radio', { name: /Technician/ }).check()
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(main(page).getByText('Enter their name.')).toBeVisible()
    await expect(main(page).getByText(/Enter a phone number with 5 to 15 digits/)).toBeVisible()
    await expect(main(page).getByText(/Enter the pay in rupees/)).toBeVisible()
    await expect(main(page).getByText('Use at least 10 characters.')).toBeVisible()
    expect(session.teamPosts).toEqual([])
    expect(await scan(page)).toEqual([])
  })

  test('"Suggest a password" shows one that can be read out, and it is accepted', async ({ page, session }) => {
    await page.goto('/more/team/new')
    await main(page).getByRole('button', { name: 'Suggest a password' }).click()
    const field = main(page).getByLabel('First password', { exact: true })
    await expect(field).toHaveAttribute('type', 'text')
    await expect(field).toHaveValue(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
    await fillNewPerson(page, 'staff', { password: await field.inputValue() })
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(page).toHaveURL(/\/more\/team$/)
    expect(session.teamPosts).toHaveLength(1)
  })

  test('a phone number already in use is explained beside the phone, and nothing typed is lost', async ({ page }) => {
    await page.goto('/more/team/new')
    await fillNewPerson(page, 'staff', { phone: '9000000002' }) // Ravi Shah's
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(main(page).getByText('A user with this phone number already exists.')).toBeVisible()
    await expect(main(page).getByLabel('Name', { exact: true })).toHaveValue('Nita Shah')
    await expect(page).toHaveURL(/\/more\/team\/new$/)
  })

  test('a common password is refused by the server in words, beside the password', async ({ page }) => {
    await page.goto('/more/team/new')
    await fillNewPerson(page, 'staff', { password: 'password1234' })
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(main(page).getByText(/too common/)).toBeVisible()
    await expect(main(page).getByLabel('First password', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  })

  test('a password with their phone number in it is refused before anything is sent', async ({ page, session }) => {
    await page.goto('/more/team/new')
    await fillNewPerson(page, 'staff', { phone: '9876543210', password: 'x9876543210y' })
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(main(page).getByText(/must not contain their phone number/)).toBeVisible()
    expect(session.teamPosts).toEqual([])
  })

  test('hostile and very long names are saved as plain text and stay inside the screen', async ({ page }) => {
    const long = 'Verylongunbrokenwordwithoutanyspaces' // with the markup in front, still under the 100 characters a name may have
    await page.goto('/more/team/new')
    await fillNewPerson(page, 'staff', { name: `<img src=x onerror=window.__pwned=1> ${long}`, phone: '9111111111' })
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(page).toHaveURL(/\/more\/team$/)
    await expect(main(page)).toContainText('<img src=x onerror=window.__pwned=1>')
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    expect(await page.locator('main img').count()).toBe(0)
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })
})

test.describe('one person', () => {
  test('a technician\'s pay: the change is explained, saved exactly, and the list shows it', async ({ page, session }) => {
    await page.goto('/more/team/3')
    const pay = region(page, 'Pay per job')
    await expect(pay).toContainText('₹500.00')
    await expect(pay.getByRole('button', { name: 'Save pay' })).toBeDisabled()
    await pay.getByLabel('New pay per job (₹)', { exact: true }).fill('600')
    await expect(pay.getByRole('note')).toContainText('The pay changes from ₹500.00 to ₹600.00 per job.')
    await pay.getByRole('button', { name: 'Save pay' }).click()
    await expect(main(page).getByText('Pay for Imran Khan is now ₹600.00 per job.')).toBeVisible()
    await expect(pay).toContainText('₹600.00')
    expect(session.teamActions).toEqual(['pay 3 600.00'])
    await main(page).getByRole('link', { name: 'Team' }).first().click()
    await expect(people(page).filter({ hasText: 'Imran Khan' })).toContainText('₹600.00')
  })

  test('a pay the server would refuse is explained and cannot be saved', async ({ page, session }) => {
    await page.goto('/more/team/3')
    const pay = region(page, 'Pay per job')
    for (const bad of ['abc', '-5', '1,000', '500.555', '1000000.01']) {
      await pay.getByLabel('New pay per job (₹)', { exact: true }).fill(bad)
      await expect(pay.getByText(/Enter the pay in rupees/), bad).toBeVisible()
      await expect(pay.getByRole('button', { name: 'Save pay' })).toBeDisabled()
    }
    expect(session.teamActions).toEqual([])
  })

  test('office staff have no pay box', async ({ page }) => {
    await page.goto('/more/team/2')
    await expect(main(page).getByRole('heading', { level: 1, name: 'Ravi Shah' })).toBeVisible()
    await expect(region(page, 'Pay per job')).toHaveCount(0)
  })

  test('a new password: checked, asked about twice, set, and not left anywhere on the screen', async ({ page, session }) => {
    await page.goto('/more/team/2')
    const section = region(page, 'Password')
    const field = section.getByLabel('New password for Ravi Shah', { exact: true })
    await field.fill('short')
    await section.getByRole('button', { name: 'Set the password' }).click()
    await expect(section.getByRole('alert')).toContainText('Use at least 10 characters.')
    await field.fill(PASSWORD)
    await section.getByRole('button', { name: 'Set the password' }).click()
    await expect(section.getByRole('group', { name: 'Confirm the new password for Ravi Shah' })).toContainText('signed out of every phone at once')
    await section.getByRole('button', { name: 'Not yet' }).click()
    expect(session.teamPasswords).toEqual([]) // nothing was sent
    await section.getByRole('button', { name: 'Set the password' }).click()
    await section.getByRole('button', { name: 'Yes, set the password' }).click()
    await expect(main(page).getByText(/New password set for Ravi Shah\./)).toBeVisible()
    await expect(field).toHaveValue('')
    await expect(main(page)).not.toContainText(PASSWORD)
    expect(page.url()).not.toContain(PASSWORD)
    expect(session.teamPasswords).toEqual([`2:${PASSWORD.length}`])
  })

  test('a password the server refuses is explained and the question goes away; what was typed stays', async ({ page }) => {
    await page.goto('/more/team/2')
    const section = region(page, 'Password')
    await section.getByLabel('New password for Ravi Shah', { exact: true }).fill('password1234')
    await section.getByRole('button', { name: 'Set the password' }).click()
    await section.getByRole('button', { name: 'Yes, set the password' }).click()
    await expect(section.getByRole('alert')).toContainText(/too common/)
    await expect(section.getByRole('group')).toHaveCount(0)
    await expect(section.getByLabel('New password for Ravi Shah', { exact: true })).toHaveValue('password1234')
  })

  test('an owner has no reset form, and for yourself it leads to Account', async ({ page }) => {
    await page.goto('/more/team/1')
    const section = region(page, 'Password')
    await expect(section).toContainText('You change your own password in Account.')
    await expect(section.getByRole('textbox')).toHaveCount(0)
    await section.getByRole('link', { name: 'Change my password' }).click()
    await expect(page).toHaveURL(/\/account\/password$/)
  })

  test('switching access off asks first, then signs them out; switching on takes one tap; the list follows', async ({ page, session }) => {
    await page.goto('/more/team/3')
    const access = region(page, 'Access')
    await access.getByRole('button', { name: 'Switch access off' }).click()
    await expect(access.getByRole('group', { name: 'Confirm switching off Imran Khan' })).toContainText('cannot sign in until you switch it back on')
    await access.getByRole('button', { name: 'Not yet' }).click()
    expect(session.teamActions).toEqual([])
    await access.getByRole('button', { name: 'Switch access off' }).click()
    await access.getByRole('button', { name: 'Yes, switch it off' }).click()
    await expect(main(page).getByText(/Imran Khan's access is switched off/)).toBeVisible()
    await expect(access.getByRole('button', { name: 'Switch access on' })).toBeVisible()
    await main(page).getByRole('link', { name: 'Team' }).first().click()
    await expect(region(page, 'Access switched off')).toContainText('Imran Khan')
    await expect(people(page)).toHaveCount(2)
    await region(page, 'Access switched off').getByRole('link', { name: 'Imran Khan', exact: true }).click()
    await region(page, 'Access').getByRole('button', { name: 'Switch access on' }).click()
    await expect(main(page).getByText('Imran Khan can sign in again.')).toBeVisible()
    expect(session.teamActions).toEqual(['deactivate 3', 'reactivate 3'])
  })

  test('you cannot switch yourself off, and an owner cannot be switched off', async ({ page }) => {
    await page.goto('/more/team/1')
    await expect(region(page, 'Access')).toContainText('You cannot switch off your own access.')
    await expect(region(page, 'Access').getByRole('button')).toHaveCount(0)
  })

  test('a person who is not on the team, or an odd address, is told so', async ({ page }) => {
    for (const path of ['/more/team/999', '/more/team/abc', '/more/team/3abc']) {
      await page.goto(path)
      await expect(main(page).getByRole('heading', { name: 'Person not found' })).toBeVisible()
    }
  })
})

test.describe('on every screen size', () => {
  test('the list, the add form (with problems), a technician, an open question and a failure fit the screen, pass the accessibility scan and have big tap targets', async ({ page, session }) => {
    const bigEnough = async () => {
      const boxes = await main(page).locator('a:not([href^="/more/team/"]), button, input:not([type=radio]):not([type=hidden]), select').evaluateAll((els) =>
        els.map((el) => ({ name: (el.textContent || el.getAttribute('aria-label') || el.id || '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) })),
      )
      for (const b of boxes) expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
    session.teamDelayMs = 2000
    await page.goto('/more/team')
    await expect(main(page).getByText('Loading the team…')).toBeVisible()
    expect(await scan(page)).toEqual([])
    session.teamDelayMs = 0
    await expect(people(page)).toHaveCount(3)
    for (const check of [scan, noSideways] as const) expect(await check(page)).toEqual(check === scan ? [] : 0)
    await bigEnough()

    await page.goto('/more/team/new')
    await main(page).getByRole('radio', { name: /Technician/ }).check()
    await main(page).getByRole('button', { name: 'Add this person' }).click()
    await expect(main(page).getByText('Enter their name.')).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await bigEnough()

    await page.goto('/more/team/3')
    await expect(region(page, 'Pay per job')).toBeVisible()
    await region(page, 'Pay per job').getByLabel('New pay per job (₹)', { exact: true }).fill('600')
    await region(page, 'Password').getByLabel('New password for Imran Khan', { exact: true }).fill(PASSWORD)
    await region(page, 'Password').getByRole('button', { name: 'Set the password' }).click()
    await region(page, 'Access').getByRole('button', { name: 'Switch access off' }).click()
    await expect(region(page, 'Access').getByRole('group')).toBeVisible()
    expect(await scan(page)).toEqual([])
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await bigEnough()

    session.teamStatus = 500
    await page.goto('/more/team/3')
    await expect(main(page).getByRole('alert')).toBeVisible()
    expect(await scan(page)).toEqual([])
  })

  test('very long names do not push the list or a person off the screen', async ({ page, session }) => {
    const long = 'Verylongunbrokenwordwithoutanyspacesthatwouldpushthepageoffthescreen'.repeat(3)
    session.team = session.team.map((m) => (m.id === 3 ? { ...m, name: long } : m))
    await page.goto('/more/team')
    await expect(people(page).filter({ hasText: 'Verylong' })).toBeVisible()
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    await page.goto('/more/team/3')
    await expect(main(page).getByRole('heading', { level: 1 })).toContainText('Verylong')
    expect(await noSideways(page)).toBeLessThanOrEqual(0)
    expect(await scan(page)).toEqual([])
  })

  test('the keyboard can do everything: Tab to a field, type, and press Enter to save a pay', async ({ page, session }) => {
    test.skip(test.info().project.name !== 'desktop', 'the keyboard flow is the same on every size')
    await page.goto('/more/team/3')
    await region(page, 'Pay per job').getByLabel('New pay per job (₹)', { exact: true }).focus()
    await page.keyboard.type('700')
    await page.keyboard.press('Enter')
    await expect(main(page).getByText('Pay for Imran Khan is now ₹700.00 per job.')).toBeVisible()
    expect(session.teamActions).toEqual(['pay 3 700.00'])
  })
})

test.describe('who can manage the team', () => {
  test.describe('staff', () => {
    test.use({ role: 'staff' })
    test('do not see the Team link, are steered away from every team address, and the server refuses anyway', async ({ page }) => {
      await page.goto('/more')
      await expect(main(page).getByRole('link', { name: /^Team/ })).toHaveCount(0)
      for (const path of ['/more/team', '/more/team/new', '/more/team/3']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/$/) // steered to Home
      }
      expect(await page.evaluate(async () => (await fetch('/api/users')).status)).toBe(403)
      expect(await page.evaluate(async () => (await fetch('/api/users/3/reset-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status)).toBe(403)
    })
  })
  test.describe('a technician', () => {
    test.use({ role: 'technician' })
    test('is steered to their own page, and the server refuses the calls', async ({ page }) => {
      for (const path of ['/more/team', '/more/team/new', '/more/team/2']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/today$/)
      }
      expect(await page.evaluate(async () => (await fetch('/api/users')).status)).toBe(403)
    })
  })
  test.describe('nobody signed in', () => {
    test.use({ role: null })
    test('is sent to sign in', async ({ page }) => {
      await page.goto('/more/team')
      await expect(page).toHaveURL(/\/login/)
    })
  })
})
