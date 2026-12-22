import { defineConfig } from '@playwright/test'

const PORT = Number(process.env['E2E_PORT'] ?? 5173) // 5173 is the address the backend trusts; E2E_PORT is only for a machine where it is taken

// The same screens are checked at the sizes people really use. "channel: chrome" uses the installed Chrome, so no
// browser download is needed locally (CI runners have Chrome too).
const chrome = { channel: 'chrome' as const }

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0, // a test that needs a retry is a flaky test: fix it instead
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', ...chrome },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: 'small-phone', use: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: 'tablet', use: { viewport: { width: 820, height: 1180 }, hasTouch: true, deviceScaleFactor: 2 } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'npm run dev',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false, // always our own fresh server, so we never test something stale
    timeout: 60_000,
  },
})
