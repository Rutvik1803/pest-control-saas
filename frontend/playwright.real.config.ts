import { defineConfig } from '@playwright/test'

// Browser tests against the REAL backend and database (the local Docker test database only; the account script
// refuses anything else). Start nothing by hand: this file starts, and stops, both servers itself.
export default defineConfig({
  testDir: './e2e-real',
  globalSetup: './e2e-real/global-setup.ts',
  fullyParallel: false,
  workers: 1, // shared temporary accounts and a real login rate limit: run one test at a time
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    {
      command: '../backend/.venv/bin/python -m uvicorn app.main:app --port 8000',
      cwd: '../backend',
      // This throwaway server only: the default 20 logins a minute per address is far too low for two browser runs
      // that deliberately make many wrong guesses. The real limit is covered by the backend's own tests.
      env: { RATE_LIMIT_LOGIN_PER_MINUTE: '200' },
      url: 'http://127.0.0.1:8000/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: false, timeout: 60_000 },
  ],
})
