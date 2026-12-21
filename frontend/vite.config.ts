import path from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// The browser only ever talks to its own address. Anything under /api is forwarded to the backend, with the
// "/api" prefix removed. That keeps the app and the API on one site, so the login cookie and the backend's
// Origin check work without loosening any security setting. In production a reverse proxy does the same job.
const API = 'http://127.0.0.1:8000'
const proxy = { '/api': { target: API, rewrite: (path: string) => path.replace(/^\/api/, '') } }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  // The backend only trusts http://localhost:5173, so fail loudly instead of silently moving to another port.
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'], // browser tests live in e2e/ and run with Playwright
    restoreMocks: true,
  },
})
