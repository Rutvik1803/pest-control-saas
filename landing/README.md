# Landing page (PestMate)

One self-contained page for owners of small pest control businesses: [index.html](index.html) plus the screenshots in [images/](images/) (made-up data only, copied from `docs/images/screens/`). It is a **showcase**: what the app does, how it works, how data is kept private, and common questions. There are no prices, plans or free-trial promises on it (removed 2026-12-27; the old pricing section is in git history).

Open it by double-clicking `index.html`. It has no build step and no outside requests (no fonts, no scripts, no trackers).

## The name

**PestMate**, chosen 2026-12-27. On that day `pestmate.vercel.app` looked unclaimed on Vercel (it answered "deployment not found"). That is not a trademark check: search Google, the app stores, Instagram and IP India's trademark search before spending money on it. The old placeholder, Pestly, was already taken on Vercel.

## Before the link is shared

| What | Where | Now |
|---|---|---|
| WhatsApp number every demo button opens | `CONTACT.whatsapp` in the script at the bottom of `index.html` | set on 2026-12-29 (the owner's own number; it is public on the page, so anyone can message it) |
| What the demo buttons should do | `index.html` | open WhatsApp to the number above. **If this page is only a portfolio showcase, decide whether strangers should be invited to message you for a demo at all** (see the note below) |
| Privacy notice and terms | [privacy.html](privacy.html), [terms.html](terms.html), linked in the footer | written 2026-12-27 in plain words to match what the page does. They are a sensible showcase notice, not legal advice: have a qualified person review them before this page is used to sign up real customers |
| Vercel's Hobby plan | vercel.com | meant for personal, non-commercial use, as remembered. A portfolio piece fits; a page that solicits paying customers is more clearly commercial |

## Putting it on Vercel (a second, separate project)

1. Vercel, **Add New, Project**, import the same repository, `pest-control-saas`.
2. **Project Name:** `pestmate`.
3. **Root Directory: Edit, choose `landing`.** (Without this Vercel would deploy the whole app again.)
4. **Application Preset: Other.** Leave Build Command, Output Directory and Install Command empty. No environment variables.
5. **Deploy.** Read the address Vercel shows (never assume it: if a name is taken Vercel adds letters).
6. Open it, check the page, then the demo buttons.

Every push to `main` redeploys both projects. That is harmless (this one is a few files). A real domain such as `pestmate.in` costs money (check the price) and is added under the project's Settings, Domains; then the landing page can be the main address and the app `app.pestmate.in`.

## If the first deploy fails with `cd frontend && npm ci` ... "No such file or directory"

That happened on 2026-12-29: the landing project ran the **app's** install command inside the `landing` folder, where there is no `frontend`. The page is plain files, so `landing/vercel.json` now says "no install, no build, serve this folder as it is" (a test keeps it that way). If it ever happens again, open the landing project's **Settings, Build and Deployment** and check: Root Directory is `landing`, Framework Preset is **Other**, and the Install, Build and Output overrides are **off** (empty).

## Editing the page

`vercel.json` sends a strict Content-Security-Policy that allows exactly the home page's one inline style and one inline script, by their hash, plus stylesheet files from the same site (the Privacy and Terms pages use `legal.css` and have no script and no inline style at all). **If you edit the page's `<style>` or `<script>`, refresh the policy**, or the browser will block the changed code:

```
cd backend && .venv/bin/python scripts/update_landing_policy.py
```

`backend/tests/test_landing_config.py` fails until you do, and also checks that nothing on the page loads from another site, that there are no inline event handlers, and that every picture exists.

## What the page may say

Never promise more than the app does today: WhatsApp reminders open WhatsApp ready to send (nothing is sent automatically); the app is English only; GST invoices are not built (the FAQ says so); the app opens with no signal but needs a connection to read or save data; there are no customer reviews because there are no customers yet, so none are shown.

## The privacy notice must stay true

[privacy.html](privacy.html) says the page has no accounts, forms, cookies, analytics or outside requests, and that the WhatsApp buttons open WhatsApp with a ready-written message. `backend/tests/test_landing_config.py` fails if the home page starts to use cookies or browser storage, make network calls, add a form or an analytics tool. If you change what the buttons do (for example to a mail link), or add anything that collects data, change the notice first.
