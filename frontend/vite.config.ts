import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

import { stampServiceWorker } from './src/pwa/stamp.ts'

// The browser only ever talks to its own address. Anything under /api is forwarded to the backend, with the
// "/api" prefix removed. That keeps the app and the API on one site, so the login cookie and the backend's
// Origin check work without loosening any security setting. In production a reverse proxy does the same job.
const API = 'http://127.0.0.1:8000'
// 5173 is the address the backend trusts. The browser-test runs may pick another free port through E2E_PORT (never needed
// normally), for example when another project's dev server already holds 5173; the backend they start is told to trust it.
const PORT = Number(process.env['E2E_PORT'] ?? 5173)
const proxy = { '/api': { target: API, rewrite: (path: string) => path.replace(/^\/api/, '') } }

/** After a build, writes a fingerprint of the built app into dist/sw.js, so browsers notice that there is a new version. */
function stampServiceWorkerPlugin(): Plugin {
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const dist = path.resolve(import.meta.dirname, 'dist')
      const worker = readFileSync(path.join(dist, 'sw.js'), 'utf8')
      const page = readFileSync(path.join(dist, 'index.html'), 'utf8')
      const files = readdirSync(path.join(dist, 'assets')).filter((name) => /\.(js|css)$/.test(name)).map((name) => `/assets/${name}`)
      // The fingerprint covers the page, the worker and every built piece, so any change to the app changes the worker file.
      const hash = createHash('sha256').update(page).update(worker)
      for (const file of [...files].sort()) hash.update(readFileSync(path.join(dist, file)))
      writeFileSync(path.join(dist, 'sw.js'), stampServiceWorker(worker, hash.digest('hex').slice(0, 16), files))
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), stampServiceWorkerPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  // The backend only trusts one address, so fail loudly instead of silently moving to another port.
  build: {
    rolldownOptions: {
      output: {
        // The libraries (React, the router, forms, validation) go in their own file. Its name only changes when a library does, so
        // an update to the app downloads the small file that changed and not the libraries again: this matters on a weak signal.
        codeSplitting: { groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/ }] },
      },
    },
  },
  server: { port: PORT, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'], // browser tests live in e2e/ and run with Playwright
    restoreMocks: true,
  },
})
