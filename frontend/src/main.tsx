// First, before anything that builds a form check: it must be set before any schema is created (see lib/zodConfig.ts).
import './lib/zodConfig'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import App from './App.tsx'
import { SessionProvider } from './features/auth/session'
import './index.css'
import { createQueryClient } from './lib/queryClient'
import { listenForInstallOffer } from './pwa/install'
import { PwaBanners } from './pwa/PwaBanners'
import { registerServiceWorker } from './pwa/register'

const queryClient = createQueryClient()
listenForInstallOffer()
registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionProvider>
          <PwaBanners />
          <App />
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
