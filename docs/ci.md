# Continuous integration (CI)

Every push and every pull request is tested automatically on a clean GitHub machine. A green tick means the backend, the frontend and the browser tests all passed from a fresh checkout. A red cross means something broke, and the run says what.

The workflow is [.github/workflows/ci.yml](../.github/workflows/ci.yml). It **only tests. It never deploys** (automatic deployment is deliberately not set up until there is a real place to deploy to).

## What runs (five jobs, in parallel)

| Job | What it does | Typical time |
|---|---|---|
| **Backend** | A throwaway Postgres 16 is started. The tables are created with Alembic as the owner role, the limited `app_user` role gets a login (as in `docs/deployment.md`), then: all backend tests, the live-server and attack-style checks (`scripts/e2e_check.py`), `bandit` (insecure code patterns) and `pip-audit` (known-vulnerable libraries). | about 6 minutes |
| **Frontend** | `npm ci`, then `npm run check` (lint, typecheck, API types up to date, unit tests, build), then `npm audit --audit-level=high`. | about 2 minutes |
| **Browser** | Real Chrome at four screen sizes against a fake server: layout, tap sizes, accessibility scans, keyboard use, hostile text. Then the **built** app (`npm run e2e:pwa`: a production build served as a phone gets it) for installability, opening offline, updates, and that no data is ever kept. | about 6 minutes |
| **Real backend** | Real Chrome against the real backend and a real throwaway database, creating and deleting throwaway accounts. Proves the security rules end to end. | about 4 minutes |
| **Secrets** | `gitleaks` over the **whole history** (every commit), the same version as the pre-commit hook. | under 1 minute |

When a browser job fails, its Playwright traces are kept for 7 days under the run's **Artifacts** (a trace shows the page at each step; open it with `npx playwright show-trace <file>`).

## Safe by design

- **Read-only, no secrets.** The workflow can only read the repository (`permissions: contents: read`) and uses **no GitHub secrets**. The database passwords in it are throwaway values for a database that exists only inside the run; they protect nothing.
- **Pinned actions.** Each third-party action is pinned to an exact commit hash, not a movable tag, so a compromised tag cannot change what runs. Each hash was checked against GitHub when the workflow was written. `.github/dependabot.yml` opens a weekly pull request to refresh them; nothing merges automatically.
- **Exact library versions.** `backend/constraints.txt` lists the exact version of every Python library the tests ran against. CI and the Docker image install with `-c constraints.txt`, so a new release of a library cannot silently change what is tested or shipped. The frontend gets the same guarantee from `package-lock.json` and `npm ci`.
- **Install scripts stay off** (`frontend/.npmrc`), as on a developer machine.
- **Runs cancel when superseded:** a newer push to the same branch cancels the older run.
- **Time limits** on every job, so a stuck run cannot burn minutes.
## The one security advisory CI ignores, and why

`pip-audit` reports **GHSA-rr9w-vmjp-9cg9** on Pillow 13.0.0 (the newest version; no fixed release exists yet): a crash in Pillow's `ImageMath` integer divide and modulo on a crafted image. This app only opens, checks and re-saves photos and never uses `ImageMath`, so the weakness cannot be reached. The workflow ignores exactly that advisory (`--ignore-vuln`), with the reason beside it, and `backend/tests/test_code_rules.py` **fails if `ImageMath` is ever used**, so the reasoning cannot quietly stop being true. **When a fixed Pillow is released:** update `backend/constraints.txt` and delete the ignore flag. (Found on 2026-12-22 by running the scanner before a commit.)

## Running the browser tests when port 5173 is taken

The app is always served on port 5173 (the address the backend trusts), and CI uses exactly that. On a developer machine where something else already uses 5173 (for example another project's dev server), set `E2E_PORT` for the browser runs only: `E2E_PORT=5174 npm run e2e` and `E2E_PORT=5174 npm run e2e:real`. The test servers then use that port, and the throwaway backend is told to trust it. Nothing else changes, and nothing running on the old port is touched.

## Rehearsing locally (how this was verified)

Before the first push, the workflow's commands were run from a **fresh clone** of the branch, with no `.env`, against a **brand-new empty Postgres container**. That proves the committed files are enough and the setup works from nothing. To repeat it:

```bash
git clone --branch <branch> . /tmp/rehearsal && cd /tmp/rehearsal/backend
docker run -d --name ci-db -e POSTGRES_USER=pest_owner -e POSTGRES_PASSWORD=ci-throwaway-owner -e POSTGRES_DB=pestcontrol -p 127.0.0.1:5439:5432 postgres:16-alpine
python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt -c constraints.txt
export MIGRATION_DATABASE_URL=postgresql+psycopg://pest_owner:ci-throwaway-owner@127.0.0.1:5439/pestcontrol
export DATABASE_URL=postgresql+psycopg://app_user:ci-throwaway-app@127.0.0.1:5439/pestcontrol
.venv/bin/alembic upgrade head   # then ALTER ROLE app_user LOGIN PASSWORD 'ci-throwaway-app', then pytest
```

## Updating things on purpose

- **Python libraries:** `pip install -U -r requirements.txt && pip freeze > constraints.txt`, run every test, then commit the new `constraints.txt` (a one-line comment at the top says how).
- **Actions:** merge Dependabot's pull request (check the new version's release notes first), or look up the commit with `git ls-remote --tags https://github.com/<owner>/<action>.git <tag>`.
- **gitleaks:** change the version and the recorded sha256 in the `secrets` job together (the checksum comes from the release's `checksums.txt`), and the version in `.pre-commit-config.yaml`.

## What CI does not do (and why)

- **No deployment** (CD). There is no host yet. When there is one, the first releases stay manual; automating them comes after.
- **Chrome only.** Safari and Firefox are not tested. The browser job uses the Chrome that GitHub's machines already have.
- **No real phone, no real WhatsApp link, no load test.** Those need a person or a staging environment.
- **It cannot judge a misunderstanding of what the business needs.** Real use will.

## If a run fails

1. Open the run on GitHub (the **Actions** tab, or click the red cross beside a commit) and open the failed job. The failing step is expanded.
2. Backend or frontend step failing: the message is the same as on your laptop. Reproduce it with the same command.
3. Browser job failing: download the **Artifacts** traces and open them with `npx playwright show-trace`.
4. If it passes on your laptop but fails in CI, the difference is usually the operating system (Linux vs macOS), the time zone (CI is UTC), or a file that was never committed. Rehearsing from a fresh clone (above) shows which.
