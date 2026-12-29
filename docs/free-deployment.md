# Free deployment log (Vercel + Neon + Backblaze B2)

A running diary of putting the app online for free so customer #1 can try it. Updated after every step. For the general (paid or self-hosted) guide see [deployment.md](deployment.md); for what must be true before real customer data goes in see [before-going-live.md](before-going-live.md).

**Started:** 2026-12-24. **Goal:** the app on the internet, free, in about 2 to 3 hours, so a friend with a pest control business can use it from a phone.

> **Honest warning.** Free-tier rules were *not* looked up on the day (the search was stopped). Everything said below about limits and prices is from memory. Each step says what to check on the provider's own page. Nothing here is advice on commercial terms: read each provider's terms yourself.

## The picture

```
 phone / browser
       |  https://<project>.vercel.app          (one address, one site)
       v
 +-------------------- Vercel project ---------------------+
 |  /            -> the React app (static files from dist/)|
 |  /api/*       -> the Python backend (a serverless       |
 |                  function; "/api" is removed first)     |
 +----------+----------------------+-----------------------+
            |                      |
            v                      v
   Neon (PostgreSQL 16)     Backblaze B2 (photo files, private)
   customers, jobs, bills   reached only by the backend
```

Why one address: the login cookie and the backend's "foreign site" check only work when the web app and the API are on the same site. Do not split them across two addresses.

## Words used here
- **Serverless function:** code that starts when a request arrives and stops afterwards. No disk that lasts, no background jobs, a slow first request after a quiet spell ("cold start").
- **Connection pooler:** a middleman between the app and the database so many short-lived functions do not each open a database connection. Our tenant setting is per transaction (`set_config(..., true)` in `backend/app/auth.py`), which is the safe kind for a pooler.
- **Bucket:** a private folder in the cloud for files (our photos).
- **Environment variable:** a setting (like a password) given to the running app from outside the code, never stored in git.

## Rules for this whole job
- **Never paste a password, key or connection string into chat, git, a screenshot or a file in the repo.** Put them in your Mac's environment (for commands) and in Vercel's Environment Variables page (for the app). If one is pasted anywhere by mistake, rotate it (make a new one) right away.
- **Use a personal email** for these accounts, not an employer's. Turn on **two-step sign-in** on all three (they will hold the keys to the customer's data).
- **Give each service the least it needs:** Vercel sees only this one repository; the bucket key works on one bucket only; the app connects as the limited `app_user`, never the owner.
- **No real customer data until** the checklist in [before-going-live.md](before-going-live.md) section 3 is done (backups and one restore tried).

## The steps

| # | Step | Who | Status |
|---|---|---|---|
| 1 | Create the three free accounts | You | accounts made 2026-12-24 (personal email, Vercel linked to GitHub); 3 checks still to confirm, see step 1 |
| 2 | Code changes (photo storage, Vercel entry, `vercel.json`, database pooler mode) | Claude | **done 2026-12-24** (not yet committed) |
| 3 | Create the Neon project; set the database addresses on your Mac | You | **done 2026-12-24** |
| 4 | Run migrations on Neon and the live-server checks against it | Claude | **done 2026-12-24** |
| 5 | Create the private photo bucket and a one-bucket key (Backblaze B2: Cloudflare R2 asked for a card) | You, then Claude tested it | **done 2026-12-24** |
| 6 | Connect the repo to Vercel, add the environment variables, deploy | You | **deployed 2026-12-25** (one setting to correct: `CORS_ORIGINS`) |
| 7 | Fix what the first deploy shows | Claude | **done 2026-12-25** (`CORS_ORIGINS` corrected and redeployed, rechecked) |
| 8 | Create the friend's owner account, try it on a real phone | You | not started |

---

### Step 1. Create the three free accounts (about 20 minutes)

Only sign up. No keys, no projects yet.

**Before you start:** have your **personal** email ready (the one on your GitHub), and a password manager or a safe place for passwords.

1. **Neon** (the database). Go to neon.tech and sign up with your personal email or your personal GitHub. Do not create a project yet. It should not ask for a card.
2. **Cloudflare** (photo storage, called R2). Go to dash.cloudflare.com and sign up. In the left menu look for **R2 Object Storage**. Some accounts must add a payment method before R2 switches on, even for the free allowance. **If it asks for a card, stop. Do not enter one.** Tell Claude first; there is another way.
3. **Vercel** (the hosting). Go to vercel.com/signup and choose the **Hobby** plan. Sign in with the **personal GitHub account that owns the repository**. When GitHub asks which repositories Vercel may see, choose **Only select repositories** and pick only `pest-control-saas`. Read Vercel's terms for the Hobby plan: as remembered it is meant for non-commercial use, which matters once a real business relies on it.
4. On **all three**, turn on **two-step sign-in** (an authenticator app is best).

**Report back:** for each service, "done", plus: did Cloudflare ask for a card? What exactly did Vercel say about the Hobby plan? (a screenshot of the plan page is fine, with nothing secret in it).

**Done when:** you can sign in to all three, and none has asked for a card (or you have told Claude if one did).

---

### Step 2. Code changes (Claude): done 2026-12-24

All of this is on your Mac only. Nothing was sent anywhere and no account was needed.

**What was built**
| Change | Where | What it does |
|---|---|---|
| Photo storage can be a private cloud bucket | `backend/app/storage.py`, `config.py` | `STORAGE_BACKEND=disk` (default, as before) or `s3`. Same four calls, same rules: random keys, strict key pattern, never overwrite, private. The `s3` backend refuses to start without its bucket and keys |
| Pooler mode for the database | `backend/app/db.py`, `config.py` | `DB_POOLER_MODE=true`: the query time limit is set inside each transaction (not as a connection option), prepared statements off. Needed for Neon's pooled address |
| The way into the backend for Vercel | `api/index.py`, `backend/app/serverless.py` | Removes a leading `/api` from the path and hands everything to the normal backend |
| Vercel settings | `vercel.json` | Build (`npm ci`, `npm run build`, serve `frontend/dist`), `/api/*` to the function, every other address to the app, the proven security headers, cache rules, what the function must not carry |
| Python libraries for Vercel | `requirements.txt`, `.python-version` (3.13), `.vercelignore` | A plain list of every package the server needs, each pinned exactly (41 packages; see the first-deploy note in step 6). New library: `boto3` (five pinned files added to `constraints.txt`) |
| The new settings written down | `backend/.env.example` | The cloud and pooler settings, commented out |

**How it was checked**
- Backend tests: **902 pass** (862 before + 40 new: cloud storage 21, pooler mode 5, the `/api` wrapper 5, `vercel.json` 9).
- Live-server script: **342/342**, 0 notes. `bandit` clean. `pip-audit` clean (the one documented Pillow ignore).
- A planted-bug round: **18/18** caught (see entry 62 in [problems-and-fixes.md](problems-and-fixes.md)).
- Real findings on the way: a hole in the old key check, and a start-up error that would have printed the secret key. Both fixed.

**What this does NOT prove yet** (it needs the real services, steps 3 to 7)
- That Vercel accepts Python 3.13, Node 24 (the frontend demands 24 or newer and the install is strict), and `requirements.txt` with `-r` and `-c` lines. If one is refused, the first deploy says so, and we adjust.
- Vercel's current limits on request and response size and run time (photos pass through the function). Test with the largest photo the app allows.
- ~~That the real bucket accepts "do not overwrite" (`IfNoneMatch`).~~ **Answered in step 5: Backblaze B2 does not; it is now a setting (`S3_CONDITIONAL_WRITE=false`).**
- Whether Vercel sets the visitor's real address in `X-Forwarded-For` so the rate limit can count each visitor. Until checked, leave `TRUST_PROXY_HEADERS` off: then every visitor shares one count (600 a minute), which is fine for a trial.
- That a pooled Neon address behaves like the local test (the live-server script against Neon is step 4).

**The settings to give Vercel later (step 6).** Type them into Vercel's Environment Variables page, never into a file or chat. Values in `<angle brackets>` come from steps 3 and 5.

| Variable | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `DATABASE_URL` | the **pooled** Neon address, for the limited `app_user` role |
| `DB_POOLER_MODE` | `true` |
| `DB_CONNECT_TIMEOUT_SECONDS` | `10` (a sleeping database needs longer to wake) |
| `REQUEST_TIMEOUT_SECONDS` | `8` (so our clean 504 comes before the host cuts the request; check Vercel's limit) |
| `CORS_ORIGINS` | `["https://<your project>.vercel.app"]` exactly, a JSON list. Wrong means every login gets 403 |
| `STORAGE_BACKEND` | `s3` |
| `S3_CONDITIONAL_WRITE` | `false` (Backblaze B2 drops the connection on the "never overwrite" header) |
| `S3_BUCKET`, `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | from step 5: all five are in `~/photos.env` (bucket `pest-photos-control`, region `eu-central-003`) |

`MIGRATION_DATABASE_URL` is **not** given to Vercel. It uses the owner role and is set only on your Mac, for migrations and the one-off owner command, with the **direct (not pooled)** Neon address.

### Step 3. The Neon database: done 2026-12-24

- **Project:** database `pest-db`, role `pest-db_owner`, **PostgreSQL 16.16**, region **Singapore** (`ap-southeast-1`). So the Vercel functions go in Singapore too (`sin1`): the API and the database should sit close together.
- **Where the addresses live:** `~/neon.env` in your home folder (outside the repo, permissions `600`, so only your user can read it). It has `NEON_DIRECT` (migrations and admin commands, owner role) and `NEON_POOLED` (the pooled address the app will use). Load it in a terminal with `source ~/neon.env`. Never commit it, never paste it into chat.
- **Checked (read-only):** both addresses connect. The database is empty (0 tables) and the `app_user` role does not exist yet.
- **Good to know:** Neon's owner role is not a superuser but **can bypass row-level security** (`BYPASSRLS`) and can create roles. That is fine because the app never uses the owner: it will use `app_user`, which step 4 creates **without** that power, and step 4 checks it.
- **A slip to record:** the real owner password was pasted into the chat once (the chat is saved on this Mac). Only the owner role is affected: the app and Vercel never get the owner password, only `app_user`'s. **Before any real customer data goes in, reset it** (Neon console, Roles, `pest-db_owner`, Reset password) and edit `~/neon.env`.

### Step 4. Migrations and checks on Neon: done 2026-12-24

**What was done** (all with the addresses in `~/neon.env`, nothing printed)
1. `alembic upgrade head` with the **direct owner address**: Neon is at revision **0009**. Migration 0001 itself creates the `app_user` role (no login, not a superuser, no bypass of row-level security), so no extra step was needed.
2. `app_user` was given a login with a **random 40-character password**, written only to `~/neon.env` as `NEON_APP_DIRECT` and `NEON_APP_POOLED`. (**`NEON_APP_POOLED` is what Vercel gets as `DATABASE_URL`.**)
3. The limits of `app_user` were checked through the pooled address: not a superuser, **cannot bypass row-level security**, cannot create roles, databases or tables, cannot read the migration table, cannot change or delete the audit log, belongs to no other role, and with no business named it sees zero customers. All pass.
4. **Neon's schema was compared with the local test database**, which all 902 tests ran against: 118 columns, 14 tables' security flags, 10 policies, 92 constraints, 38 indexes, 46 `app_user` grants, 13 sequences: **identical**.
5. The **live-server script (342 checks) ran against Neon** the way production will run: pooled `app_user` address, `DB_POOLER_MODE=true`, `DB_CONNECT_TIMEOUT_SECONDS=10`. **342/342 passed, 0 notes**, and it left 0 businesses, 0 users, 0 sessions. It took about 10 minutes over the internet (about a minute locally).
6. Three of our own test files ran against Neon through the pooled address (schema security, pooler mode, every-endpoint): all pass (one comparison test is skipped there, on purpose, see below). The database was empty again afterwards.

**What Neon taught us**
- **The pooler really does refuse the old connection option.** A test that built a normal connection against the pooled address got Neon's error: `unsupported startup parameter in options: statement_timeout`. That is exactly why `DB_POOLER_MODE` exists, and it proves the app would have failed on its first login without it. The test that compares the two modes is skipped when the address is a pooler.
- **`users` has no row-level security, by design** (login must find a person before it knows the business). It was the same locally. A check of mine flagged it, and the project's own schema test already lists it as the one exception; its isolation is by explicit filters in every query, and tested.
- **Neon's owner role can bypass row-level security.** The app never uses it.

**Safety notes**
- The Neon database is **empty**: no demo data, no customer. The owner and the friend's business are created in step 8.
- Reminder: **reset the owner password** before real data goes in (it was pasted in chat once). Then edit `NEON_DIRECT` and `NEON_POOLED` in `~/neon.env`. The app's own login is unaffected.

### Step 5. The photo bucket (Backblaze B2): done 2026-12-24

- **Why not Cloudflare R2:** it asked for a card, so it was dropped. Backblaze B2 (S3-compatible, first 10 GB free, no card, as Backblaze states) was used.
- **Where it lives:** bucket `pest-photos-control`, **private**, region `eu-central-003` (Europe; a little slower from Singapore, a 2 MB photo wrote in 1.5 s and read in 1.0 s). The bucket's settings and key are in `~/photos.env` (permissions `600`, outside the repo). Load with `source ~/photos.env`.
- **The key:** `pest-app`, limited to this one bucket (confirmed by asking Backblaze's own login API). It cannot touch other buckets or other keys. It *can* change this bucket's own settings (Backblaze's "Read and Write" includes that), so the live test also asks Backblaze whether the bucket is still `allPrivate`.
- **Slips to record:** the first key pasted in chat was the account-wide one (it could delete any bucket and make or delete keys); it was replaced with the one-bucket key. **Both keys were pasted in chat. Delete the first one (`pest-control-keys`) in Backblaze (App Keys), and before real customer photos go in, make a new `pest-app` key and edit `~/photos.env`.** The app and Vercel only ever get the one-bucket key.
- **Tested against the real bucket** (the opt-in `backend/tests/test_storage_live.py`, run with `RUN_LIVE_STORAGE_TEST=1` after `source ~/photos.env`): write, read back, missing file, delete twice, a stranger with no key refused (both address styles), Backblaze reports the bucket `allPrivate`, a 2 MB file is quick, and the **whole app** (upload, view, delete, erase a customer) works with the real bucket. **5/5 pass, and the bucket is left empty.**

**What the real service taught us (three things no fake bucket could)**
1. **Backblaze B2 drops the connection on the "never overwrite" header** (`If-None-Match`). It is now a setting: `S3_CONDITIONAL_WRITE=false` for B2. Without the header, files cannot collide only because every key has 128 random bits and every upload gets a new key. That was accepted; the header stays on by default for services that understand it.
2. **A plain delete on B2 only hides the file.** After one delete, two old versions and a "hidden" marker were still stored. For an erased customer that is not erasure. Delete now removes **every version and marker by its id** (tested to leave nothing, also in the erase test). A second line of defence you can add in Backblaze: bucket **Lifecycle Settings: "Keep only the last version of the file"**.
3. **A change I made on a guess was not needed and was removed:** I first set boto3's checksum option, a known fix for some services. A direct probe showed B2 works without it, so it went again.

### Step 6. The Vercel project (you): in progress

**Pushed first:** everything Vercel needs is on GitHub `main` (`vercel.json` also pins the functions to Singapore, `sin1`).

1. Vercel dashboard, **Add New, Project**, import `pest-control-saas` (it can only see that repository).
2. **Framework Preset: Other.** Root Directory `./`. Leave install, build and output alone: `vercel.json` sets them (`cd frontend && npm ci`, `cd frontend && npm run build`, `frontend/dist`).
3. **Environment Variables** (Production only), on the same page:

| Name | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `DATABASE_URL` | the pooled `app_user` address in the `postgresql+psycopg://` form (copy to the clipboard with the command below, tick **Sensitive**) |
| `DB_POOLER_MODE` | `true` |
| `DB_CONNECT_TIMEOUT_SECONDS` | `10` |
| `REQUEST_TIMEOUT_SECONDS` | `8` |
| `CORS_ORIGINS` | `["https://<your project's real address>"]`, exactly, as a JSON list. **Do not guess it:** Vercel names are first come first served, so `pest-control-saas.vercel.app` already belonged to someone else's project and ours became `pest-control-saas-lac.vercel.app` |
| `STORAGE_BACKEND` | `s3` |
| `S3_BUCKET` | `pest-photos-control` |
| `S3_ENDPOINT_URL` | `https://s3.eu-central-003.backblazeb2.com` |
| `S3_REGION` | `eu-central-003` |
| `S3_CONDITIONAL_WRITE` | `false` |
| `S3_ACCESS_KEY_ID` | from `~/photos.env` (clipboard command below, **Sensitive**) |
| `S3_SECRET_ACCESS_KEY` | from `~/photos.env` (clipboard command below, **Sensitive**) |

Do **not** add `MIGRATION_DATABASE_URL` (the owner login stays on your Mac) and leave `TRUST_PROXY_HEADERS` out.

**Copying a secret without showing it or pasting it in chat** (Terminal; then paste into Vercel; clear the clipboard afterwards with `pbcopy < /dev/null`):
```
source ~/neon.env;   printf %s "$NEON_APP_POOLED" | sed 's#^postgresql://#postgresql+psycopg://#' | pbcopy
source ~/photos.env; printf %s "$S3_ACCESS_KEY_ID" | pbcopy
source ~/photos.env; printf %s "$S3_SECRET_ACCESS_KEY" | pbcopy
```
4. Before deploying, check **Settings, General, Node.js Version**: the frontend needs 24 or newer. If only older versions are offered, stop and tell Claude.
5. **Deploy.** If the build fails, copy the error text (not any secret) to Claude.
6. Tell Claude the production address Vercel shows (it is not secret).

*Possible first-deploy problems, all expected:* Vercel not offering Node 24 or Python 3.13; a limit on the size of the function; the address differing from `CORS_ORIGINS`.

**First deploy, 2026-12-24 (commit `fe27dd5`): the frontend built, the API setup failed.**
- Vercel first guessed the preset **Services** (it found the backend, the frontend and our `api/` folder) and said the repo "needs a vercel.json to configure its services". Fix: set **Application Preset to Other**.
- **Good:** `npm ci` and the frontend build worked on Vercel (so **Node 24 is accepted**; build in under a second, entry file 46 kB plus the 468 kB vendor file).
- **Failed:** `PYTHON_REQUIREMENTS_PARSE_ERROR: could not parse requirements.txt: Error parsing included file`. Vercel's reader could not follow the `-r backend/requirements-prod.txt` and `-c backend/constraints.txt` lines. Fix: the root `requirements.txt` is now a **plain list of 41 exactly pinned packages** (no includes, extras or comments), written by `backend/scripts/vercel_requirements.py` from what the backend really installs. A test fails if the file drifts or turns back into something Vercel cannot read (planted-bug round 6/6). Proof it is complete: only that file was installed into a brand-new empty environment and the Vercel entry loaded from it.
- Still to see on the next deploy: that Vercel accepts Python 3.13 (`.python-version`) and the function size.

**Second deploy (commit `33d0652`): succeeded.** Vercel used **Python 3.13** (from `.python-version`), installed the 41 packages with `uv`, built in 26 s and deployed. The frontend build is under a second.

**The address:** `https://pest-control-saas-lac.vercel.app` (Vercel's own choice, because the plain name was already taken by a stranger's site).

### Step 7. Live checks on the real site (Claude), 2026-12-25

| Check | Result |
|---|---|
| `/api/health` | 200 `{"status":"ok"}`; the API's own headers pass through (`no-store`, `default-src 'none'`, nosniff, DENY, HSTS) |
| `/api/ready` (opens the database through the Neon pooler) | **200 ready**; first call 1.7 s (Neon waking up), then 0.3 s |
| Where the function runs | **`sin1` (Singapore)**, from the `x-vercel-id`: beside the database, as set in `vercel.json` |
| Page headers on `/login`, assets, `sw.js`, manifest, a deep address | The Content-Security-Policy is **identical to the one proven in a real browser**; HSTS, nosniff, DENY, no-referrer; assets `immutable`; `sw.js` and the manifest `no-cache`; `/customers/12` serves the app. (`/login` is `max-age=0, must-revalidate`, the same effect as `no-cache`) |
| Visitor asks for the customer list | 401 |
| API docs and the API description in production | 404 and 404 |
| Login from a foreign website | 403 |
| Login from the real site | first 403 (`CORS_ORIGINS` held my wrong guessed address, which allowed the stranger's site and refused ours); **after the fix and a redeploy: 401 `Invalid phone or password`** (the site check passes). Only our own address gets a permission header, with credentials; the stranger's address and a foreign site get none |

**Fixed by you:** `CORS_ORIGINS` set to `["https://pest-control-saas-lac.vercel.app"]` and redeployed; rechecked as in the row above.

### A test account on the live site (2026-12-25)

A clearly labelled **test business** was made on the live site so the app can be explored without touching a real business: **"Test Pest Control (demo data)", business id 61**, with an owner, office staff and two technicians, all made-up data (8 customers, 4 services, 9 jobs, 3 finished visits, 1 photo, 2 bills with 1 paid, a UPI payment, a warranty ending soon). It was filled **through the live site's own API**, signing in as each person, so it exercised the real production stack, including the photo going to the Backblaze bucket.

- **Logins:** in `~/test-logins.txt` (permissions `600`, outside the repo): site address, one random password for all four, and the four phone numbers (`9000012001` owner, `...02` staff, `...03` and `...04` technicians). It is **not** the friend's account.
- **Checked on the live site:** the owner signs in (cookie is `__Host-session`, Secure, HttpOnly, SameSite=Lax), Home shows today 1 / tomorrow 3 / unpaid 11,800 / 2 reminders / 1 warranty ending, the photo comes back through the app from the real bucket, a technician sees only own visits and gets 403 on the customer list and on team pay.
- **Removing it later:** delete business 61 (all its rows) and its photo folder `61/` in the bucket (every version). The project's own `scripts/test_account.py` refuses anything but a local database on purpose, so a one-off cleanup is written when needed. Claude does it on request.

### The landing page (PestMate), a second Vercel project (prepared 2026-12-27)

The showcase page in `landing/` (no prices) is deployed as its **own** Vercel project from the same repository, with Root Directory `landing`, so it never mixes with the app's strict policy. Steps, the name, what is still missing (the real WhatsApp number, a privacy page) and how to edit it safely are in [../landing/README.md](../landing/README.md). The first deploy (2026-12-29) failed because the app's install command (`cd frontend && npm ci`) ran in the landing folder; `landing/vercel.json` now states no install, no build, and serves the folder as it is. `landing/vercel.json` sends a policy built from the page's own inline code by hash; a test and `backend/scripts/update_landing_policy.py` keep them in step, and the page was opened in real Chrome with exactly those headers (nothing blocked; a control with a wrong hash proved the browser enforces it).

### Notifications on the live site (built 2026-12-25, not yet switched on live)

What it is: a technician's phone gets a message when a job is assigned to them (problem 64 in [problems-and-fixes.md](problems-and-fixes.md), design in [system-design.md](system-design.md)). The code is written and tested; it needs three things on the live site, in this order. **Do not deploy the code first**: the new code expects the new table.

1. **Make the key pair (you, once, in Terminal).** It writes `~/vapid.env` (permissions `600`, outside the repo) and never prints the secret:
   ```
   cd ~/Personal/pest-control/backend && source .venv/bin/activate && python scripts/make_vapid_keys.py --subject https://pest-control-saas-lac.vercel.app
   ```
   It refuses to overwrite an existing file, because a new pair would make every phone that subscribed with the old one stop receiving messages until it subscribes again. Keep this file safe: if it is lost, make a new pair and turn notifications on again on each phone.
2. **Add the table to the live database (Claude, after the OK).** Migration `0010` adds `push_subscriptions` (additive, harmless to the running version). Then the schema is compared with the local one, as in step 4.
3. **Give Vercel the three settings** (Settings, Environment Variables, Production). Copy each secret without showing it (clipboard commands as in step 6):

   | Variable | Value |
   |---|---|
   | `VAPID_PUBLIC_KEY` | from `~/vapid.env` (not secret) |
   | `VAPID_PRIVATE_KEY` | from `~/vapid.env`, tick **Sensitive** |
   | `VAPID_SUBJECT` | `https://pest-control-saas-lac.vercel.app` (a bare address: no path, no slash at the end) |

   ```
   source ~/vapid.env; printf %s "$VAPID_PUBLIC_KEY" | pbcopy
   source ~/vapid.env; printf %s "$VAPID_PRIVATE_KEY" | pbcopy
   ```
4. **Deploy the code** (commit and push; Vercel redeploys). Check `/api/push/config` as a signed-in person: `enabled` should be `true`.
5. **On the iPhone:** fully close the app and open it again (tap "Update now" if shown). Sign in as the **technician** (test login `9000012003`), open **Account**, tap **Turn on notifications**, allow it, then **Send a test notification**. The notification should appear within seconds. Then, on a computer, sign in as the **owner** and make a job for that technician for today or tomorrow: the phone should show "New job assigned", and tapping it opens the Today screen.

*iPhone rules (as remembered, verify if it does not work):* it only works for the app opened from the Home Screen, on iOS 16.4 or newer, and the "Allow" question must come from a tap. If the screen says it is blocked, the phone's Settings, Notifications, Pest Control is where to change it.

### Step 8. The friend's owner account: created 2026-12-25

- **Business "Pro Safe Pest Solutions", business id 62**, one owner login, made with the same steps as `backend/app/create_owner.py` (one transaction, argon2id hash). The owner's name was first a placeholder and was then set to the real name with one database update (restricted to this business's single owner row).
- **The password** is random (14 characters, no look-alike letters) and written only to `~/prosafe-login.txt` (permissions `600`, outside the repo). Give it to the owner privately and ask them to change it after the first sign-in (Account page). The phone number is not written in this repository.
- **Checked on the live site:** the owner signs in; the business name is right; Home is empty; the owner sees **none** of the test business's customers, jobs or team (row-level security working in production); the team is only the owner; no services yet (the owner sets their own price list); a wrong password gets 401.
- **The live database now holds two businesses:** 61 (the made-up test business) and 62 (the friend's).

**Still to do before real customers are entered** ([before-going-live.md](before-going-live.md) section 3): turn on and **restore-test a backup**; **reset the Neon owner password** and **replace the Backblaze key** (both were pasted in chat); decide on the Vercel Hobby plan terms; the privacy notice.

---

## Decisions (with the reason)
- **2026-12-24: Vercel for the web app and the Python API in one project.** One address makes the cookie and the foreign-site check work with no loosening. *Fallback if the Python API will not run well on Vercel:* keep Vercel for the web app only and run the API on a container host.
- **2026-12-24: Neon for the database** (real PostgreSQL 16, lets us create our two roles so the row-level isolation still holds). Supabase was the alternative; it bundles things we do not use and pauses free projects after inactivity.
- **2026-12-24: Backblaze B2 for photos, not Cloudflare R2.** R2 asked for a payment card even for its free allowance, and the rule was not to enter one. B2 is S3-compatible, so the code was unchanged apart from two settings; Backblaze says the first 10 GB is free and needs no card. Chosen after R2 (private by default, S3-compatible so a later move is easy) was planned first. Photos in the database were rejected: they would fill the small free storage quickly. Vercel Blob was the alternative.

## Open questions (to settle before real data goes in)
- Is the Vercel Hobby plan allowed for a real business's use? If not: Vercel Pro, or a different host for the API.
- Where does Neon keep the data (region), and is that acceptable for customers' personal data? Pick the region closest to India.
- Backups: what does Neon's free plan keep, and for how long? Plan: also run our own backup script on a schedule, and photos need their own copy.

## Problems met and how they were solved
*(filled in as they happen; the big picture log for the whole project is [problems-and-fixes.md](problems-and-fixes.md))*
