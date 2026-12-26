import { generateKeyPairSync } from 'node:crypto'

import { defineConfig } from '@playwright/test'

const PORT = Number(process.env['E2E_PORT'] ?? 5173) // normally 5173, the address the backend trusts; E2E_PORT only for a machine where it is taken
const ORIGIN = `http://localhost:${PORT}`

// Push notifications are switched on for this throwaway server with a key pair made fresh for every run (nothing is stored or committed).
// The private key goes to the server as PKCS8 text, the public key as the 65-byte point a browser needs, both URL-safe base64.
const vapid = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const VAPID = {
  VAPID_PRIVATE_KEY: vapid.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
  VAPID_PUBLIC_KEY: vapid.publicKey.export({ type: 'spki', format: 'der' }).subarray(-65).toString('base64url'),
  VAPID_SUBJECT: 'https://example.org',
}

// Browser tests against the REAL backend and database (the local Docker test database only; the account script
// refuses anything else). Start nothing by hand: this file starts, and stops, both servers itself.
export default defineConfig({
  testDir: './e2e-real',
  globalSetup: './e2e-real/global-setup.ts',
  fullyParallel: false,
  workers: 1, // shared temporary accounts and a real login rate limit: run one test at a time
  retries: 0,
  reporter: [['list']],
  use: { baseURL: ORIGIN, channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    {
      command: '../backend/.venv/bin/python -m uvicorn app.main:app --port 8000',
      cwd: '../backend',
      // This throwaway server only: the defaults (20 logins and 600 requests a minute per address) are far too low for
      // browser runs that deliberately make many wrong guesses and create dozens of records. The real limits are
      // covered by the backend's own tests (and the real server did answer 429 to these tests, as it should).
      env: { RATE_LIMIT_LOGIN_PER_MINUTE: '200', RATE_LIMIT_PER_MINUTE: '20000', CORS_ORIGINS: JSON.stringify([ORIGIN]), ...VAPID },
      url: 'http://127.0.0.1:8000/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    { command: 'npm run dev', url: ORIGIN, reuseExistingServer: false, timeout: 60_000 },
  ],
})
