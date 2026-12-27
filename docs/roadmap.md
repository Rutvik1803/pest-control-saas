# Roadmap: what to build after the 28 steps

Written 2026-12-24, when the 28 steps were done and tested. Nothing here is built. Keep this file honest: when something is built, move it to the "Done" list at the bottom and say where it is recorded.

**How to read it**
- **Known gap** = already written down somewhere in these docs as deferred, so we knew about it.
- **Idea** = a suggestion, not yet asked for by anyone. Check with real owners before building.
- **Size** is a rough guess in working days for one person (S = 1 to 2, M = 3 to 7, L = 8 or more). They are guesses, not promises.
- **Ask first** means a person must answer something before any code is written.

The rule that keeps this app good is the one we followed in the 28 steps: one small step at a time, tested at four layers, then a deliberate "planted bug" round. Do not skip that for the items below.

---

## 0. Before the first real customer (not code, see [before-going-live.md](before-going-live.md))

Do these first. None of the features below matter if these are not done.

- Confirm the GitHub repo is private, and that CI is green on GitHub.
- Deploy: HTTPS, `ENVIRONMENT=production`, `CORS_ORIGINS`, a paid backed-up database, photo volume.
- Backups on, and one restore actually tried.
- A privacy notice (India's DPDP Act 2023) written with a qualified person.
- Publish the landing page ([../landing/README.md](../landing/README.md)): set the real WhatsApp number, confirm the name, add privacy and terms pages (the page shows no prices: they were removed on 2026-12-27).
- Sit with customer #1 for a full week of real use and write down every complaint. **That list should outrank everything below.**

---

## 1. Soon: what the first few customers will probably ask for

### 1.1 GST invoices (Known gap, Ask first, M)
Bills are numbered but are not GST invoices. The customer is not registered yet, so it was deferred on purpose. Once a business registers, they need GSTIN on the bill, GST split into CGST/SGST or IGST, and HSN/SAC codes. Ask a chartered accountant what a pest control invoice must show before building. Do not guess tax rules.

### 1.1b Make the installed app complete on a phone (Found in real use, S to M)
Found when the owner put the app on an iPhone's home screen (see problem 63 in [problems-and-fixes.md](problems-and-fixes.md)). The printable bill, receipt and report now have a way back. Still open: **(a)** opening a photo "full size" shows a plain image with no way back (build an in-app photo viewer with a Close button); **(b)** an installed app has **no browser Share or Print menu**, yet the screens tell the owner to "use your browser's Print or Share option", so sending a bill to a customer is awkward. A real **Share** button (the phone's share sheet, so the bill can go straight to WhatsApp) would solve it and overlaps with 1.2. Also check every other place that opens a new tab (WhatsApp links leave the app, which is fine, but should be tried on a real phone).

### 1.2 A real bill file to send (Known gap, S to M)
Today the owner uses the browser's Print to PDF. Customers expect a file or a link on WhatsApp. Two ways: a generated PDF, or a private, hard-to-guess, expiring link. If it is a link, the security note in [security.md](security.md) applies: it must be unguessable and revocable, and show only that bill.

### 1.3 Forgot-password and optional 2FA (Known gap, M)
Today an owner resets a team member's password, and a locked-out owner needs an administrator command. A paying owner will get locked out. Add self-service reset (by a code sent to their phone) and optional two-step sign-in for the owner role. Use a vetted service for sending the code; never invent our own.

### 1.4 Repeat service plans, also called AMC contracts (Idea, M to L)
Many pest control customers pay for a yearly plan with visits every 2 or 3 months. Today each visit is a separate job. A "plan" would create the future visits and reminders automatically. This is probably the biggest money feature for a small owner, because it turns one-off jobs into repeat income. Ask the customer how they sell it today.

### 1.5 Reports the owner can read in a minute (Idea, M)
"How much did we earn this month? Which service sells most? Which technician did how many jobs? Who owes me the most?" Start with 4 plain numbers and a month picker. Do not build a dashboard maze.

### 1.6 Gujarati and Hindi (Known gap, M to L)
The app is English only (decided at the start). Technicians and some owners will prefer Gujarati or Hindi. Needs a translation setup in the frontend and a person who can write the words well. Machine translation is not enough for buttons people trust with money. Customer's WhatsApp reminder wording can already be edited, so that part works in any language.

### 1.7 Fix whatever customer #1 reports (Ask first)
Reserve room for this. Real use always finds small things that 4,000 tests did not.

---

## 2. Next: so it can be sold to many businesses (a real SaaS)

These are what turn "one customer" into "a product".

### 2.1 Self-service sign-up and onboarding (Known gap, M to L)
Today a new business is created by an administrator command (`python -m app.create_owner`). To sell widely: a sign-up page, phone verification, a short setup guide (business name, services and rates, first technician), and a sample-data option. Without this, you must create every account by hand.

### 2.2 Subscription billing (Idea, L)
The landing page no longer shows prices (removed 2026-12-27), and nothing in the app charges anyone or enforces limits. Needs: a payment provider (Razorpay or similar; never store card details ourselves), plan limits (technicians per plan), a free trial that ends, "payment failed" handling, and GST on our own invoices. Until then, collect the first customers' fees by hand (UPI) and keep a list.

### 2.3 An admin screen for you, the operator (Idea, M)
See every business, whether it is active, when it signed up, and when it last used the app. Without it you are blind and support is guesswork. Must never show a customer's private data without a clear reason. Any access must be logged.

### 2.4 Whole-business export (Idea, S to M)
Today you can export one customer's data. An owner leaving (or asking "can I have all my data?") needs everything in one file: customers, jobs, bills, payments. Also lets you keep the promise on the landing page.

### 2.5 Email or WhatsApp notices to the owner (Idea, S to M)
"Your account locked", "your trial ends in 3 days", "payment failed". Today none of these exist.

---

## 3. Make the field work smoother

### 3.1 Saving visits with no signal (Idea, L, trade-off)
Technicians visit basements and godowns with weak signal. Today a save with no signal fails at once with a clear message (decided on purpose: no save may fire by itself later). A queue that saves when the signal returns is kinder to technicians, but it brings real risks: double saves, a bill made on stale data, and a phone that is lost with unsent work. If we do it, only for a technician finishing a visit, with a visible "waiting to send" list, and proven by tests. Ask technicians how often it really happens first.

### 3.2 Payment by UPI link or QR on the bill (Idea, M)
The business's UPI id is already stored. Show a QR on the bill; later a payment link that marks the bill paid automatically. Automatic marking needs a payment provider and careful tests, because it moves money.

### 3.3 Day plan and map links (Idea, S to M)
Order the day's visits by area and give a "navigate" link per visit. A cheap start is a link that opens the address in the map app. Full route optimisation is much bigger and probably not worth it for a small business.

### 3.4 Chemicals and stock (Idea, M to L, Ask first)
Which chemical, how much, what is left in stock. Useful for safety records and cost. Ask whether the owner wants it; small owners often do not track this.

### 3.5 Ask for a Google review after a good visit (Idea, S)
One tap WhatsApp message after a finished job, using the same click-to-send style as reminders. Cheap, and good for a local business.

### 3.6 Customer-facing page (Idea, L, Ask first)
A link where a customer sees their warranty, next visit and bills, without signing in as staff. This opens a new kind of user and a new set of risks (the link, what it shows). Do only after 1.2 is done carefully.

### 3.6b More notifications (the first is built, 2026-12-25; the rest are Ideas)
**Built:** a technician is told when a job is assigned to them (problem 64). **Next, in this order:** "your visit was changed or cancelled" to the technician (the same outbox, a different message); a morning "you have 3 visits today" (needs a scheduled job; on the free Vercel plan a daily one is realistic); for the owner and office: "a visit was finished", "a bill was paid", and a morning summary of overdue visits and unpaid bills. Each is small now that the table, sender, outbox, screen and service worker exist. Keep the rule: a lock screen message never names a customer.

### 3.7 Automatic WhatsApp sending (Known gap, L, Ask first)
Today a person taps Send. Automatic needs the paid WhatsApp Business Platform: customers' numbers and messages would pass through that provider, templates need approval, and "STOP" must be applied automatically. A real privacy and cost decision. Do it only if owners say the tapping is the problem.

---

## 4. AI features (your target roles, so these matter for your story too)

Rules already written in [security.md](security.md), **keep them**: send the minimum to the model (no names, phones or addresses unless truly needed); **a human approves every AI-written message** before a customer sees it; log input, output and cost per call without personal details; treat customer text as untrusted, because it can contain instructions meant to steer the model.

Ideas, most useful first (all **Idea**, none asked for by an owner yet):
1. **"Ask your business" in plain words** (M to L): "Who has not paid for over 30 days?", "Which warranties end this month?" The model turns the question into one of our *existing, already-secured* queries. It must never write raw SQL against the database, and must never see another business's data.
2. **Draft the reminder or follow-up message** (S to M): the owner gets a friendly draft in their own words and edits it before sending. A human always taps Send.
3. **Service report from technician notes and photos** (M): turn a quick note ("cockroach, kitchen, gel, 2 bait points") into a neat report for the customer. The technician checks it.
4. **Speak a job instead of typing it** (M): voice note in, a filled-in job form out, for the owner to confirm. Works well in Gujarati and Hindi if the speech model is good enough; test that before promising.
5. **Smart "who to call this week"** (M): rank warranty ends and quiet customers, with a reason in one line.

Build each one with a way to measure whether it is right (a small test set of real-looking examples), not just a demo that looks good.

---

## 5. Engineering health (so it stays good as it grows)

- **Know when it breaks** (S to M, do at deployment): error reporting, uptime check, and a log you can search. Without it you hear about failures from angry customers. Make sure no personal data goes into logs.
- **Photos in object storage** (Known gap, M): photos sit on a volume today. Move to storage like S3 when there are many businesses, with private access only.
- **Faster customer search** (Known gap, S): add a trigram index when one business grows past thousands of customers. Not needed now.
- **A load test** (S to M): find out how many businesses and users one server handles before a customer finds out.
- **Staging copy** (S to M): a second environment to try releases before real customers see them.
- **Independent security test** (Known gap, Ask first): a penetration test, or at least a second reviewer. Do it before a second business signs up.
- **Keep dependencies fresh** (ongoing): merge the weekly dependency pull requests after CI passes; swap out the ignored Pillow advisory when a fixed version exists ([ci.md](ci.md)).
- **Disk space on your laptop** (S): it hit 98% during this work and stopped a commit. Clear old Docker images and caches before big test runs.

---

## 6. Business and marketing (not code)

- Put the landing page on a real domain; add a contact form or keep WhatsApp as the only door.
- Record a 60-second phone demo video; owners trust a video more than a paragraph.
- After customer #1 has used it for a month, ask for a real quote or testimonial **with permission**, and a short before/after story. Do not publish made-up reviews.
- Test the price with 5 to 10 owners before putting any price on the landing page again. The earlier numbers were guesses, and the page now shows none.
- A simple tracker (a sheet is enough): who asked for a demo, who started a trial, who paid, who left and why.

---

## Suggested order

1. Section 0 (deploy safely, customer #1 in real use for a week or two).
2. 1.7 (fix what they report), then 1.3 (forgot password / 2FA), 1.2 (shareable bill).
3. 1.1 GST when the customer registers, and 1.4 repeat plans, which is probably the feature that earns the most.
4. 2.1 sign-up and 2.2 subscription billing when 3 or more owners want it.
5. AI items from section 4, one at a time, starting with the draft-a-message idea.

## Questions to ask real owners (and customer #1)

- What do you still write in a notebook or WhatsApp after using the app for a week?
- Do you sell yearly plans? How many visits, how often, how do you charge?
- What would make you pay for it every month, and how much feels fair?
- Do your technicians lose signal where they work?
- Which language do your technicians prefer?
- Do you want to track chemicals and stock?

---

## Done (move items here)

*(nothing yet; the 28 steps are in [../PROGRESS.md](../PROGRESS.md))*
