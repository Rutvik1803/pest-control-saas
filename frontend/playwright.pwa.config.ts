import { defineConfig } from '@playwright/test'

// Checks of the BUILT app (what a phone really gets): the manifest, the icons, the service worker, opening offline, updating.
// The development server never registers a service worker, so these run against `vite build` + `vite preview`, on the preview
// address (4173). The API is still pretended (the same fake server as the other browser tests): no backend is needed.
export default defineConfig({
  testDir: './e2e-pwa',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', channel: 'chrome' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: false, timeout: 120_000 },
})
