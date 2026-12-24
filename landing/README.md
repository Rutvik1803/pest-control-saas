# Landing page

One self-contained page for owners of small pest control businesses: [index.html](index.html) plus the screenshots in [images/](images/) (made-up data only, copied from `docs/images/screens/`).

Open it by double-clicking `index.html`. It has no build step and no outside requests (no fonts, no scripts, no trackers), so any static host works (Netlify, Cloudflare Pages, GitHub Pages, S3).

## Decide and edit before publishing

Everything below is a **proposal**, not a fact about the product. Change it freely.

| What | Where in `index.html` | Current value |
|---|---|---|
| WhatsApp number every button opens | `CONTACT.whatsapp` in the script at the bottom | `910000000000` (placeholder, **buttons do not work until set**) |
| Product name | search `Pestly` (title, nav, footer, copy) | `Pestly` (working name, not checked for clashes) |
| Prices and team sizes | the three `.plan` blocks, including the `data-yearly` values | Solo ₹499, Team ₹999, Growing ₹1,799 a month; yearly = 10 months |
| Free trial, no setup fee, cancel any time | pricing notes, FAQ, final call to action | 14 days free, no card |
| Support promises | "Help getting started", "Priority support on WhatsApp" | proposals |

The plan limits (1 / 5 / 15 technicians) are not enforced by the app yet.

## Things the page says that are true of the app today

Never promise more than this: WhatsApp reminders open WhatsApp ready to send (nothing is sent automatically); the app is English only; GST invoices are not built (the FAQ says so); the app opens with no signal but needs a connection to read or save data; there are no customer reviews because there are no customers yet, so none are shown.

## Before the first real customer sees it

Add a privacy notice and terms page and link them in the footer (see `docs/before-going-live.md`), and put the page on HTTPS.
