# Deploying the backend

This is the guide for putting the backend on a real server. It was written and checked against the Docker image in this repo (built, started as a non-root user, health and readiness answered, migrations ran from inside it). **It has not been run on a real host yet**, so treat the first deployment as a rehearsal and do the checklist at the end before any real customer data goes in.

## What you need
- **A server that runs containers**, with a public address and **HTTPS** (a reverse proxy such as Caddy or nginx in front of the app).
- **PostgreSQL 16** (managed is best: the provider does backups and patches). Not exposed to the internet: only the app can reach it, over TLS.
- **A persistent place for photos.** The app writes photos to a folder (`UPLOAD_DIR`). Mount a persistent volume there. If you ever run more than one copy of the app, move photos to object storage (only `app/storage.py` changes).
- **A person who runs the commands below.** There is no email or SMS, so a locked-out owner is reset by the server operator (`python -m app.reset_password`).

## The image
```bash
docker build -t pestcontrol-backend backend      # from the repo root
```
It installs only what the server needs (`requirements-prod.txt`), runs as a non-root user, and contains no tests, no scripts, and no `.env`. It listens on port 8000. `GET /health` says the process is up; `GET /ready` also checks the database (use this for the platform's readiness probe).

## Settings (environment variables)
Secrets go in the platform's secret store, never in git or the image.

| Variable | What it is | Notes |
|---|---|---|
| `ENVIRONMENT` | `production` | Turns on `Secure` cookies and the `__Host-` cookie name, and hides `/docs` and `/openapi.json`. |
| `DATABASE_URL` | the app's connection | Must be the **limited `app_user` role**, never the owner. `postgresql+psycopg://app_user:<password>@<host>:5432/<db>` |
| `MIGRATION_DATABASE_URL` | the owner role | Used **only** to run migrations and the admin commands. Don't give it to the running app. |
| `CORS_ORIGINS` | your frontend's address | A JSON list, e.g. `["https://app.example.com"]`. **If it's wrong, every login returns 403.** |
| `BUSINESS_TIMEZONE` | default `Asia/Kolkata` | What "today" means for jobs, warranties, and reminders. |
| `UPLOAD_DIR` | photo folder | The image sets `/data/uploads`. Mount a persistent volume there. |
| `STORAGE_BACKEND` | `disk` (default) or `s3` | `s3` keeps photos in a private bucket on any S3-compatible service; needed where the disk does not last. Needs the next five settings. |
| `S3_BUCKET`, `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | the bucket and a key limited to it | The bucket must be **private**. The secret is never printed. For Cloudflare R2, `S3_REGION` is `auto`. |
| `S3_CONDITIONAL_WRITE` | `true` (default) or `false` | Asks the storage service to refuse writing over an existing file. Set `false` for Backblaze B2, which drops the connection on that header (checked against the real service). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | the key pair from `scripts/make_vapid_keys.py`, and a bare `https://your-site` name | Switches on push notifications. All three or none; the server refuses to start with a mismatched pair or a bad subject. The private key is a secret. Needs migration 0010. |
| `DB_POOLER_MODE` | `true` behind a connection pooler | For a serverless host and a pooled database address (for example Neon's "-pooler"). Sets the query time limit inside each transaction, and turns prepared statements off. Migrations still use the direct address. |
| `TRUST_PROXY_HEADERS` | `true` behind a proxy | Only if your proxy **overwrites** `X-Forwarded-For` itself. Otherwise leave it `false`. |
| `RATE_LIMIT_LOGIN_PER_MINUTE`, `RATE_LIMIT_PER_MINUTE` | defaults 20 and 600 per address | In memory, per process. Fine for one copy of the app. |
| `MAX_REQUEST_BYTES`, `MAX_PHOTO_BYTES`, `MAX_PHOTOS_PER_JOB` | defaults 1 MB, 8 MB, 12 | |
| `REQUEST_TIMEOUT_SECONDS`, `DB_CONNECT_TIMEOUT_SECONDS`, `DB_STATEMENT_TIMEOUT_MS` | defaults 30, 5, 15000 | The limits that stop a slow database from hanging visitors. |
| `SESSION_HOURS`, `MAX_FAILED_LOGINS`, `LOCKOUT_MINUTES` | defaults 12, 5, 15 | |

## First deployment, step by step
1. **Create the database and the owner role.** Take a note of both passwords in your secret store.
2. **Run the migrations** with the owner URL (this also creates the limited `app_user` role, which cannot log in yet):
   ```bash
   docker run --rm -e MIGRATION_DATABASE_URL=... pestcontrol-backend alembic upgrade head
   ```
3. **Give `app_user` a password** (once, outside git): `ALTER ROLE app_user LOGIN PASSWORD '<password>'`.
4. **Create the first business and owner** with a one-off container: `docker run --rm -it -e MIGRATION_DATABASE_URL=... pestcontrol-backend python -m app.create_owner`.
5. **Start the app** with the settings above, the photo volume mounted, behind the HTTPS proxy.
6. **Set up the proxy** to add its own limits too. Example (Caddy):
   ```
   app.example.com {
       encode gzip
       request_body { max_size 10MB }
       reverse_proxy backend:8000 { transport http { read_timeout 60s } }
   }
   ```
   A proxy in front is the second line of defence for size and timeouts.
7. **Turn on backups** (next section) **and restore one**.

## Serving the web app (the frontend), as an installable app
The frontend is plain files: `npm run build` in `frontend/` writes them to `frontend/dist/`. Serve that folder from the same address as the API (the app talks to `/api` on its own site), over **HTTPS**: browsers only allow an installable app and its service worker on HTTPS. What the proxy must do for the files:

| Path | Header | Why |
|---|---|---|
| `/assets/*` | `Cache-Control: public, max-age=31536000, immutable` | The names carry a fingerprint, so a file never changes under its name. |
| `/sw.js`, `/index.html`, `/manifest.webmanifest` | `Cache-Control: no-cache` | A worker or start page kept by a cache would never be replaced, so the app would never update. |
| any other address that is not `/api` | serve `/index.html` | The app decides what to show for every address (`/customers/12`, ...). |
| `/api/*` | forward to the backend | As above. |

Example (Caddy), in addition to the `reverse_proxy` block above:
```
app.example.com {
    encode gzip
    handle /api/* { reverse_proxy backend:8000 }
    handle {
        root * /srv/pestcontrol/dist
        @shell path /sw.js /index.html /manifest.webmanifest
        header @shell Cache-Control "no-cache"
        @assets path /assets/*
        header @assets Cache-Control "public, max-age=31536000, immutable"
        header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        header X-Content-Type-Options "nosniff"
        header Referrer-Policy "no-referrer"
        try_files {path} /index.html
        file_server
    }
}
```
**The Content-Security-Policy** to send with the app's pages (`index.html` and every other page the proxy answers with it). This exact policy is proven against the built app: a real-browser test (`npm run e2e:pwa`, `csp.spec.ts`) sends it as a header and uses fifteen screens, the offline start, a form and a download, and fails on anything it blocks.
```
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```
It allows no inline script and no inline style sheet, and nothing from another site (the font is bundled). `style-src-attr 'unsafe-inline'` is only for the few `style=""` attributes React sets; `blob:` is for a photo shown from the phone's own memory. Also send `Strict-Transport-Security` (the API already does in production), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` on the app's files. **This section has not been run on a real server yet:** check the headers with the browser's developer tools after the first deployment (Application tab: the manifest has no warnings, the worker is "activated"; Console: no policy violations).

The API's own answers already carry `Cache-Control: no-store`, a policy of `default-src 'none'; frame-ancestors 'none'` on JSON, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, HSTS in production, and no `Server` header; the proxy does not need to add them. The final list of what is still to do is in [before-going-live.md](before-going-live.md).

To release a new version, build and copy `dist/` over the old files. People are offered "Update now" within an hour (or the next time they come back to the app); nothing reloads by itself.

## Backups: and proving they work
- **Managed database:** turn on the provider's automatic backups and point-in-time recovery. **Restore one into a scratch database and check it** at least once, and again every few months.
- **The Docker database (local or a single server):** `python scripts/backup_and_verify.py` dumps the database, restores it into a scratch database, compares **every row** of every important table plus the migration version, archives the photos, and says OK or FAIL. Run it on a schedule (for example nightly with `--keep 14`) and watch for FAIL.
- **Photos are not in the database.** Back up the photo folder too (the script archives it; a managed volume snapshot also works).
- Backups hold real customer data: keep them private, encrypt them before copying them off the server, and never commit them.

## Updating
1. Take a backup. 2. Build the new image. 3. Run `alembic upgrade head` with the owner URL. 4. Restart the app. 5. Check `/ready`.
To roll back a migration: `alembic downgrade <previous revision>` (every migration has been tested both ways), then start the previous image.

## Running the checks against a deployment
The real-server script (`backend/scripts/e2e_check.py`) starts its own servers against a **local** database and creates temporary businesses, so don't point it at a live system. For a live system, do the browser checks below by hand.

## Before any real customer data goes in (checklist)
- [ ] The site is **HTTPS only**, and in a real browser the login cookie is `__Host-session`, `Secure`, `HttpOnly` (browser developer tools, Application, Cookies).
- [ ] `CORS_ORIGINS` is exactly the frontend's address, and logging in from the real frontend works.
- [ ] `/docs` and `/openapi.json` return 404.
- [ ] `DATABASE_URL` uses `app_user`, and `app_user` is not a superuser (`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname='app_user'` shows `f, f`).
- [ ] The database is not reachable from the internet.
- [ ] A backup has been **restored and compared** at least once.
- [ ] Photos are stored on a persistent volume and are included in backups.
- [ ] Someone other than the author has reviewed the security notes (`docs/security.md`) or the system has had a penetration test, before a second business signs up.
- [ ] The privacy basics are in place: customers are told at booking about WhatsApp messages (reply STOP to stop them), and you know how to answer a request to see or erase their data (`GET /customers/{id}/export`, `POST /customers/{id}/erase`). Check the legal side with a qualified person.
- [ ] You know who runs `python -m app.reset_password` if the owner is locked out.

## Known limits
- Rate limits are in memory, so with several copies of the app each has its own count. Use the proxy's limits as well, or a shared store.
- Photos live on local disk. Several copies of the app need shared storage.
- No two-factor login, and no email or SMS password reset. An owner's reset is done by the server operator.
- The WhatsApp reminders are click-to-send: a person sends each message from their own phone.
- The bill and the reports are web pages to print or save as PDF. A server-made PDF file is not built.
