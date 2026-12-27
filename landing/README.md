# Landing page

One self-contained page for owners of small pest control businesses: [index.html](index.html) plus the screenshots in [images/](images/) (made-up data only, copied from `docs/images/screens/`).

Open it by double-clicking `index.html`. It has no build step and no outside requests (no fonts, no scripts, no trackers), so any static host works (Netlify, Cloudflare Pages, GitHub Pages, S3).

## Decide and edit before publishing

| What | Where in `index.html` | Current value |
|---|---|---|
| WhatsApp number every demo button opens | `CONTACT.whatsapp` in the script at the bottom | `910000000000` (placeholder, **buttons do not work until set**) |
| Product name | search `Pestly` (title, nav, footer, copy) | `Pestly` (working name, not checked for clashes) |

**Pricing was removed on 2026-12-27**, so the page is a showcase: what the app does, how it works, how data is kept private, and questions. There are no prices, plans, free trial or cancellation promises on it, and the "Pricing" menu links are gone. Pricing has to be decided with real owners first (see [docs/roadmap.md](../docs/roadmap.md)). The old pricing section (three plans with a monthly and yearly toggle) is in git history if it is ever wanted again: look at the landing page before the commit that removed it.

## Things the page says that are true of the app today

Never promise more than this: WhatsApp reminders open WhatsApp ready to send (nothing is sent automatically); the app is English only; GST invoices are not built (the FAQ says so); the app opens with no signal but needs a connection to read or save data; there are no customer reviews because there are no customers yet, so none are shown.

## Before the first real customer sees it

Add a privacy notice and terms page and link them in the footer (see `docs/before-going-live.md`), and put the page on HTTPS.
