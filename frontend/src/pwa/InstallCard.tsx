import { Download } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'

import { isAppleMobile, isInstalled, showInstallOffer, useCanInstall } from './install'

/** On the More page: put the app on the home screen. Shown only when there is something to do (not when it is already installed). */
export function InstallCard({ installed = isInstalled(), apple = isAppleMobile() }: { installed?: boolean; apple?: boolean }) {
  const canInstall = useCanInstall()
  const [asked, setAsked] = useState(false)
  if (installed) return null
  if (!canInstall && !apple) return null
  return (
    <section aria-labelledby="install-heading" className="mb-4 flex max-w-xl flex-col items-start gap-3 rounded-xl border p-4">
      <h2 id="install-heading" className="text-lg font-semibold">
        Put the app on your phone
      </h2>
      {canInstall ? (
        <>
          <p className="text-base text-muted-foreground">It opens like any other app, full screen, with its own icon.</p>
          <Button
            size="lg"
            disabled={asked}
            onClick={() => {
              setAsked(true)
              void showInstallOffer().finally(() => setAsked(false))
            }}
          >
            <Download aria-hidden />
            Install the app
          </Button>
        </>
      ) : (
        <p className="text-base text-muted-foreground">On an iPhone or iPad: tap the Share button in Safari, then &ldquo;Add to Home Screen&rdquo;.</p>
      )}
    </section>
  )
}
