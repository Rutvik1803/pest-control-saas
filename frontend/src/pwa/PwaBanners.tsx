import { useState, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'

import { useOnline } from './online'
import { applyUpdate, updateStore } from './register'

/** The two things that can need saying above every screen: no connection, and a new version of the app waiting. */
export function PwaBanners() {
  const online = useOnline()
  const updateReady = useSyncExternalStore(updateStore.subscribe, updateStore.getSnapshot, () => false)
  const [updating, setUpdating] = useState(false)
  if (online && !updateReady) return null
  return (
    <div className="sticky top-0 z-50 flex flex-col">
      {online ? null : (
        <p role="status" className="bg-warning-soft px-4 py-3 text-base font-medium text-warning">
          You are offline. Screens already open stay as they are, but nothing can be saved or loaded until the signal is back.
        </p>
      )}
      {updateReady ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 bg-info-soft px-4 py-3 text-base text-info">
          <span>
            <span className="font-medium">A new version of the app is ready.</span> Updating reloads the screen, so finish what you are typing first.
          </span>
          <Button
            size="lg"
            disabled={updating}
            onClick={() => {
              setUpdating(true)
              applyUpdate()
            }}
          >
            {updating ? 'Updating…' : 'Update now'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
