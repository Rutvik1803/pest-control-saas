# Security plan

This app holds customer names, phones, home addresses, and when each home is empty. That is sensitive. The goal is a solid baseline from day one, not a perfect system. No one can promise zero vulnerabilities, so the plan also covers testing, logging, and backups.

## The biggest risks, in order

1. **One business sees another's data** (the main multi-tenant failure).
2. **Stolen or guessed logins** (weak passwords, no rate limit).
3. **Leaked secrets or photos** (keys in git, public file links).
4. **Lost data** (no backup, or a backup that was never restored).
5. **Privacy mistakes** (real data in demos, logs, or AI prompts).

## What is already in the schema

- `business_id` on every business-owned table.
- Composite foreign keys, so a job can never point to another business's customer or technician.
- Row-level security: the database hides other businesses' rows, even if app code forgets a filter. It fails closed.
- The app connects as `app_user`: not a superuser, cannot bypass row-level security, and cannot edit or delete `audit_log`.
- Passwords are stored only as hashes. Accounts have a lockout counter and `token_version` to force logout.
- CHECK constraints stop negative prices and areas.

## Checklist by phase

### Phase A: while building (before any real data exists)
- [ ] `.env` is git-ignored. Add `.env.example` with fake values. Add secret scanning (gitleaks) as a pre-commit hook.
- [ ] `business_id` comes only from the verified login token, never from the request body or URL.
- [ ] Passwords hashed with argon2id. Minimum length 10. No password in any log.
- [ ] All queries go through SQLAlchemy with bound parameters. **No SQL built with string formatting.**
- [ ] Every input is validated with Pydantic (types, lengths, allowed values).
- [ ] Roles enforced on the server: a technician sees only their own jobs and cannot see prices, other customers, or the cut of other staff.
- [ ] Set `SET LOCAL app.business_id` on every request, in one place (a single database dependency).
- [ ] **Tenant isolation tests** in CI: a user from business A requests business B's customer, job, invoice, and photo by id and gets 404 each time. One test per endpoint, written at the same time as the endpoint.
- [ ] CORS allows only our own frontend origin. No `*`.
- [ ] Error responses never show stack traces or SQL.

### Phase B: before my friend uses it for real
- [ ] HTTPS only, HSTS on, security headers (CSP, `X-Content-Type-Options`, `frame-ancestors 'none'`).
- [ ] Login in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (not `localStorage`), short-lived, with CSRF protection. *Proposed. Confirm when we build auth.*
- [ ] Rate limit login and any public endpoint. Lock the account after 5 failures (`locked_until`).
- [ ] Photos: allow only JPEG/PNG/WebP, max size 5 MB, re-encode and strip location data (EXIF), random storage key, **private bucket**, short-lived signed links.
- [ ] Bill PDF and WhatsApp links: escape user text in templates, URL-encode the WhatsApp message.
- [ ] Database not open to the internet, TLS on the connection, `app_user` for the app and a separate owner role only for migrations.
- [ ] Daily automatic backup, and **restore it once to prove it works**.
- [ ] Log security events to `audit_log` (failed logins, marking paid, deleting a customer). Logs never contain passwords, tokens, or full phone numbers.
- [ ] Dependency checks: `pip-audit`, `npm audit`, Dependabot on.
- [ ] Production uses a paid database. No real data on a free tier that expires.

### Phase C: before a second business signs up
- [ ] Self-service password reset (the only way in must not be guessable).
- [ ] Write a short privacy notice. India's DPDP Act 2023 applies once I handle customers' personal data for other businesses. I should check this with a qualified person, since I'm not a lawyer.
- [ ] Customer data export and deletion on request.
- [ ] Optional 2FA for the owner role.
- [ ] A third-party penetration test or at least a full security review.

## AI features (later)
- Send the minimum to the model: no names, phones, or addresses unless truly needed.
- A human approves every AI-written message before it reaches a customer.
- Log input, output, and cost per call, without personal details.
- Treat text from customers (WhatsApp messages) as untrusted. It can contain instructions that try to steer the model.

## Rules I never break
- No real customer data, keys, or secrets in the repo, demos, or screenshots.
- No shortcut around tenant isolation, even for "just a quick admin script".
- Found a leak? Rotate the secret first, then fix the code.
