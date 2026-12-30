export const label = 'Part 6 of 6 · Team, settings and safety'

export default async function part6(reel) {
  await reel.card({ tag: 'Part 6 of 6', title: 'Your team, settings and safety', bullets: ['Adding people: office staff and technicians', 'Pay, passwords and switching access off', 'Your business details on bills', 'The activity log: who did what', 'What each person can see', 'How your data is kept safe'], seconds: 8 })
  const { page, ctx } = await reel.phone()
  await reel.signIn(page, '9000011001')

  // --- team
  await page.goto('/more')
  await reel.frame(page, 'Back in More. Now the owner\'s tools: Team, Business details and Activity log.', { ring: [page.getByRole('link', { name: /^Team/ }), page.getByRole('link', { name: /Business details/ }), page.getByRole('link', { name: /Activity/ })] })
  await page.goto('/more/team')
  await reel.frame(page, 'Team: everyone who can sign in. The owner (you), office staff and technicians.', { settle: true })
  await reel.frame(page, 'Tap "Add a person" to let someone new use the app.', { ring: page.getByRole('link', { name: 'Add a person' }) })
  await page.getByRole('link', { name: 'Add a person' }).click()
  await reel.settle(page, 900)
  await reel.frame(page, 'Add a person. First choose what they are: Office staff, or Technician.', { ring: page.getByRole('radio', { name: /Technician/ }) })
  await page.getByLabel('Name').fill('Nilesh Bhatt')
  await page.getByLabel('Phone number').fill('9000011010')
  await reel.frame(page, 'Type their name and their phone number. The phone number is what they sign in with.', { ring: [page.getByLabel('Name'), page.getByLabel('Phone number')] })
  await page.getByRole('radio', { name: /Technician/ }).check({ force: true })
  await reel.settle(page, 500)
  await reel.frame(page, 'For a technician you also set the pay per job. It is used when you pay them later.', { ring: page.getByRole('radio', { name: /Technician/ }) })
  const pay = page.getByLabel(/pay per job/i).first()
  if (await pay.count()) {
    await pay.fill('400')
    await reel.reveal(page, pay)
    await reel.frame(page, 'For example ₹400 for every job this technician finishes.', { ring: pay })
  }
  await page.getByRole('button', { name: 'Suggest a password' }).click()
  await reel.reveal(page, page.getByRole('button', { name: 'Suggest a password' }))
  await reel.frame(page, '"Suggest a password" makes a strong first password for you. Tell it to the person. They can change it after signing in.', { ring: page.getByRole('button', { name: 'Suggest a password' }) })
  await reel.reveal(page, page.getByRole('button', { name: 'Add this person' }), 300)
  await reel.frame(page, 'Tap "Add this person". Now they can sign in.', { ring: page.getByRole('button', { name: 'Add this person' }) })
  await page.getByRole('button', { name: 'Add this person' }).click()
  await reel.settle(page, 1200)
  await reel.frame(page, 'Done. Nilesh is on the team and can sign in right away.', { settle: false })

  // --- member page
  await page.goto('/more/team')
  await reel.settle(page, 700)
  await page.getByRole('link', { name: /Imran/ }).first().click()
  await reel.settle(page, 900)
  await reel.frame(page, 'Tap a person to manage them. Here is Imran, a technician.', { settle: false })
  await reel.frame(page, 'Pay per job: change what this technician earns for each job. Only new jobs use the new amount.', { ring: page.getByRole('button', { name: 'Save pay' }) })
  await reel.reveal(page, page.getByRole('button', { name: 'Set the password' }), 250)
  await reel.frame(page, 'Password: if someone forgets theirs, set a new one here, or tap "Suggest a password". Tell them the new one.', { ring: [page.getByRole('button', { name: 'Suggest a password' }), page.getByRole('button', { name: 'Set the password' })] })
  await reel.reveal(page, page.getByRole('button', { name: 'Switch access off' }), 250)
  await reel.frame(page, 'Access: if someone leaves, tap "Switch access off". They are signed out and cannot get back in. Their old jobs and bills stay.', { ring: page.getByRole('button', { name: 'Switch access off' }) })
  await page.getByRole('button', { name: 'Switch access off' }).click()
  await reel.settle(page, 500)
  await reel.frame(page, 'The app asks you to confirm first. You can switch access back on at any time.', { ring: page.getByRole('button', { name: 'Yes, switch it off' }), settle: false })
  await page.getByRole('button', { name: /^(Keep|No|Cancel)/ }).first().click().catch(() => {})
  await reel.settle(page, 500)

  // --- business details
  await page.goto('/more/business')
  await reel.settle(page, 900)
  await reel.frame(page, 'Business details: your name, phone, address and UPI id. They are printed on every bill and receipt.', { ring: page.getByLabel('Business name') })
  await reel.reveal(page, page.getByLabel('UPI id'), 250)
  await reel.frame(page, 'The UPI id is shown on the bill so a customer can pay straight from their phone.', { ring: page.getByLabel('UPI id') })
  await reel.reveal(page, page.getByLabel('Warranty terms'), 250)
  await reel.frame(page, 'Warranty terms: the words printed on the service report, for example what the warranty covers.', { ring: page.getByLabel('Warranty terms') })
  await reel.reveal(page, page.getByRole('button', { name: 'Save changes' }), 400)
  await reel.frame(page, 'Change anything, then tap "Save changes". New bills use the new details.', { ring: page.getByRole('button', { name: 'Save changes' }) })

  // --- activity log
  await page.goto('/more/activity')
  await reel.settle(page, 1000)
  await reel.frame(page, 'Activity log: a record of who did what, and when. Bills, payments, jobs, prices, people.', { settle: false })
  await reel.frame(page, 'Tap an entry to jump straight to that job, bill or customer.', { ring: page.getByRole('link').filter({ hasText: /./ }).nth(3) })
  await reel.reveal(page, page.getByLabel('Who did it'), 200)
  await reel.frame(page, 'Filter it: by what was done, by who did it, and by a range of days. Good for settling "who changed this?"', { ring: [page.getByLabel('What was done'), page.getByLabel('Who did it')] })
  await reel.frame(page, 'Nothing here can be edited or deleted. It is the honest record of the business.', { settle: false })

  // --- who sees what: office staff
  const staff = await reel.phone()
  await reel.signIn(staff.page, '9000011002')
  await staff.page.goto('/more')
  await reel.frame(staff.page, 'Who sees what. This is an office staff sign-in: they see customers, jobs, bills and reminders, but not Team or Activity log.', { settle: true })
  await staff.ctx.close()

  // --- technician
  const tech = await reel.phone()
  await reel.signIn(tech.page, '9000011003')
  await reel.frame(tech.page, 'A technician signs in and sees only their own work: today\'s visits, and their account. No prices, no money, no other customers.', { ring: tech.page.getByRole('navigation', { name: 'Main' }) })
  await tech.ctx.close()

  await reel.card({ tag: 'Who sees what', title: 'Three kinds of sign-in', bullets: ['Owner: everything, including Team, pay and the activity log', 'Office staff: customers, jobs, bills and reminders', 'Technician: only their own visits, photos and finishing a job'], seconds: 10 })
  await reel.card({ tag: 'Safe and private', title: 'How your data is kept safe', bullets: ['Your business data is kept apart from every other business', 'Passwords are scrambled so nobody, even us, can read them', 'Bills and receipts are numbered. A wrong one is voided, not erased', 'Every change is written in the activity log', 'You can download or erase your data on request'], seconds: 12 })
  await reel.card({ tag: 'The whole app', title: 'That is the whole app', subtitle: 'Customers, jobs, bills, payments, technician pay, reminders, warranties, team and settings. All in your phone.', bullets: ['Open Part 1 again any time to remember the basics', 'Try it with your own test customer first', 'Tell us anything that is confusing, and we will make it simpler'], seconds: 12 })
  await ctx.close()
}
