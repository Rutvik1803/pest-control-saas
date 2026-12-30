export const label = 'Part 1 of 6 · Getting started'

export default async function part1(reel) {
  await reel.card({ tag: 'Pest Control app', title: 'How the app works', subtitle: 'Part 1 of 6: Getting started', bullets: ['Put the app on your phone', 'Sign in', 'The Home screen: your day at a glance', 'Moving around the app', 'Your account'], seconds: 6 })
  await reel.card({ tag: 'Step 1', title: 'Put the app on your phone', bullets: ['iPhone: open the link in Safari, tap Share, then "Add to Home Screen"', 'Android: open the link in Chrome, tap the menu, then "Install app"', 'It then opens full screen, like any other app, with its own icon'], seconds: 10 })
  await reel.card({ tag: 'Good to know', title: 'Made-up data', subtitle: 'Everything you see in these videos is made-up demo data. No real customer is shown.', seconds: 5 })

  const { page, ctx } = await reel.phone()
  await page.goto('/login')
  await reel.frame(page, 'Open the app. You will see the sign-in screen.', { ring: null })
  await page.getByLabel('Phone number').fill('9000011001')
  await reel.frame(page, 'Type your phone number.', { ring: page.getByLabel('Phone number') })
  await page.getByLabel('Password', { exact: true }).fill('Demo-Pest-2026')
  await reel.frame(page, 'Then your password. The little eye shows it if you want to check.', { ring: page.getByLabel('Password', { exact: true }) })
  await reel.frame(page, 'Tap "Sign in".', { ring: page.getByRole('button', { name: 'Sign in' }) })
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await answered
  await page.waitForURL((u) => u.pathname === '/')
  await reel.settle(page, 1200)

  await reel.frame(page, 'This is Home. It shows what needs you today.', { settle: false })
  await reel.frame(page, 'Visits today and tomorrow. Tap a card to open the list behind it.', { ring: [page.getByRole('link', { name: /visits? today/ }), page.getByRole('link', { name: /visits? tomorrow/ })] })
  await page.evaluate(() => window.scrollTo(0, 520))
  await reel.frame(page, 'Needs attention: late jobs, visits not yet confirmed by the customer, and finished jobs with no bill.', { ring: [page.getByRole('link', { name: /overdue/ }), page.getByRole('link', { name: /not confirmed/ })] })
  await page.evaluate(() => window.scrollTo(0, 1100))
  await reel.frame(page, 'Unpaid bills, WhatsApp reminders to send, warranties ending soon, and what you owe technicians.', {})
  await page.evaluate(() => window.scrollTo(0, 0))
  await reel.frame(page, 'Every number is live. Tap the refresh button at the top to update it.', { ring: page.getByRole('button', { name: /refresh/i }) })

  await reel.frame(page, 'Tap a card, for example "visits today", to see exactly which visits they are.', { ring: page.getByRole('link', { name: /visits? today/ }) })
  await page.getByRole('link', { name: /visits? today/ }).first().click()
  await reel.settle(page, 900)
  await reel.frame(page, 'Here is today\'s list of visits, with the customer and the technician.', { settle: false })
  await page.goBack()
  await reel.settle(page)

  const nav = page.getByRole('navigation', { name: 'Main' })
  await reel.frame(page, 'The bar at the bottom moves you around: Home, Customers, Jobs, Money and More.', { ring: nav })
  for (const [name, text] of [['Customers', 'Customers: everyone you work for.'], ['Jobs', 'Jobs: every quote and visit.'], ['Money', 'Money: bills to collect, and what you owe technicians.'], ['More', 'More: everything else, such as reminders, prices, your team and your settings.']]) {
    await nav.getByRole('link', { name }).click()
    await reel.settle(page, 800)
    await reel.frame(page, text, { ring: nav.getByRole('link', { name }), settle: false })
  }

  await reel.frame(page, 'More has the rest of the app. We look at each one in the next videos.', { ring: null })
  await page.evaluate(() => window.scrollTo(0, 100000))
  await reel.frame(page, 'The last entry is Account.', { ring: page.getByRole('link', { name: /^Account/ }) })
  await page.getByRole('link', { name: /^Account/ }).click()
  await reel.settle(page, 900)
  await reel.frame(page, 'Account shows who is signed in, and your role: owner, office staff, or technician.', { settle: false })
  await reel.frame(page, 'You can change your own password here. Do it once, from the first password you were given.', { ring: page.getByRole('link', { name: 'Change password' }) })
  await page.getByRole('link', { name: 'Change password' }).click()
  await reel.settle(page, 800)
  await reel.frame(page, 'Type the old password, then a new one twice. The app checks it is strong enough.', { settle: false })
  await page.goBack()
  await reel.settle(page, 800)
  await reel.frame(page, 'Notifications for a technician\'s phone are coming soon: "New job assigned".', { ring: page.getByRole('region', { name: 'Notifications' }) })
  await reel.frame(page, 'When you are done, tap "Sign out". It also ends the session on the server, so nobody can reuse it.', { ring: page.getByRole('button', { name: 'Sign out' }) })

  await reel.card({ tag: 'Works with a weak signal', title: 'No signal?', subtitle: 'The app still opens, and tells you it is offline. To see or save jobs and bills you do need a connection, so what you see is always up to date.', seconds: 9 })
  await reel.card({ tag: 'Part 1 done', title: 'Next: customers, prices and quotes', subtitle: 'Part 2 of 6', seconds: 5 })
  await ctx.close()
}
