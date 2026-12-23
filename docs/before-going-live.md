# Before going live

Everything below is something that **cannot be done in the code** (it needs a real server, a real domain, a decision, or a person). The code side is finished and tested; see [PROGRESS.md](../PROGRESS.md). Work down the list in order. Nothing here has been run on a real server yet.

## 1. Decide and check (a day)
- [ ] **The repository is private** on GitHub (Settings, "Danger Zone" shows its visibility). It was never checked from here.
- [ ] **CI is green on GitHub** (the Actions tab): the five jobs in [ci.md](ci.md) have only ever been rehearsed locally from a fresh clone.
- [ ] **Where it will run:** a host that runs containers, with a managed PostgreSQL 16 (paid, backed up, not reachable from the internet) and a place for the photo folder (a volume that is backed up).
- [ ] **A domain name** and HTTPS (a reverse proxy such as Caddy; the app needs HTTPS for sign-in cookies in production and for the offline/installable features).
- [ ] **Pending questions for the customer** (they affect the product, not the code): GST (deferred until they are registered), the wording of the reminders (the defaults were chosen without their input), and who is allowed to see what.

## 2. First deployment (an afternoon) — [deployment.md](deployment.md) has the commands
- [ ] Set the environment variables, **especially `ENVIRONMENT=production`** (switches on the `__Host-` cookie, `Secure`, HSTS, and removes `/docs`) and **`CORS_ORIGINS`** (exactly the real frontend address; if wrong, every login is refused with 403).
- [ ] Run the migrations as the owner role, give `app_user` its password, create the first business and owner (`python -m app.create_owner`).
- [ ] Serve the built frontend (`npm run build`, then the `dist/` folder) from the same address as the API with the headers in [deployment.md](deployment.md): `Cache-Control: no-cache` for `sw.js`, `index.html` and the manifest, immutable for `/assets/*`, the single-page fallback to `index.html`, and the **Content-Security-Policy** given there (proven in a real browser against the built app).
- [ ] Set the proxy's own request-size limit and timeouts (the app has its own too).
- [ ] **Check in the browser's developer tools** (Application tab): the manifest has no warnings, the service worker is "activated", the cookie is `__Host-…`, `Secure`, `HttpOnly`, `SameSite=Lax`, and the page has no Content-Security-Policy violations.
- [ ] Sign in from a real phone, add the app to the home screen, switch on flight mode and open it (it should start and say it is offline).

## 3. Data safety (before the first real customer is entered)
- [ ] **Backups on:** the provider's automatic backups with point-in-time recovery, and the photo volume. **Restore one into a scratch database and check it** ([deployment.md](deployment.md), `scripts/backup_and_verify.py`). Repeat every few months.
- [ ] The database connection uses TLS, and the database accepts connections only from the app.
- [ ] Secrets live in the host's secret store, never in git or in a chat. Rotate any secret that was ever pasted anywhere.
- [ ] Someone other than the developer knows where the backups are and how to restore them.

## 4. People and paper (before a second business signs up)
- [ ] **A short privacy notice** for customers' personal data. India's DPDP Act 2023 applies once the app holds other businesses' customers' details; this needs a qualified person, not the developer.
- [ ] **An independent security test** (a penetration test, or at least a second reviewer). The self-review is in [security.md](security.md).
- [ ] Optional: two-step sign-in for owners; telling an owner when their account locks; self-service password reset (today the owner resets a team member's, and a locked-out owner needs the administrator command).
- [ ] If automatic WhatsApp sending is ever wanted, it needs the paid WhatsApp Business Platform: customers' numbers and messages would then pass through that provider, and STOP would have to be applied automatically.

## 5. Keeping it healthy
- [ ] Watch the CI run on every push; a red cross means something broke.
- [ ] Merge the weekly dependency pull requests (Dependabot) after CI passes, and run `npm audit` and `pip-audit` occasionally.
- [ ] When a fixed Pillow is released, update `backend/constraints.txt` and delete the one ignored advisory in the workflow ([ci.md](ci.md)).
- [ ] After each release, people are offered "Update now" within an hour; nothing reloads by itself.
