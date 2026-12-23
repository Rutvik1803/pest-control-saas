import { defineConfig } from '@playwright/test'

// Makes the README screenshots (docs/images/screens/*.png) from the pretend server's MADE-UP data: no backend, no real data.
//   npm run screenshots        (uses the installed Chrome; the app is started for it)
// Re-run it after the screens change, and commit the pictures it writes.
const PORT = Number(process.env['E2E_PORT'] ?? 5173)
export default defineConfig({
  testDir: './e2e-shots',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, channel: 'chrome', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  webServer: { command: 'npm run dev', url: `http://localhost:${PORT}`, reuseExistingServer: false, timeout: 60_000 },
})
