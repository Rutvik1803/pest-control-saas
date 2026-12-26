import { Bell, BellOff } from 'lucide-react'

import { Button } from '@/components/ui/button'

import type { PushEnv } from './browserPush'
import { useNotifications } from './useNotifications'

/** Who is asking decides what the words promise: today only a technician is sent anything (a job assigned to them). */
function intro(role: 'owner' | 'staff' | 'technician'): string {
  return role === 'technician'
    ? 'Get a message on this phone when a new job is assigned to you.'
    : 'Messages for the office are coming later. You can turn notifications on now and send yourself a test to see that this phone works.'
}

/**
 * Turn notifications on or off for THIS phone. Every state says in plain words what is going on and what to do, because the usual
 * reasons they do not work (an iPhone not yet on the home screen, a phone setting that says no) are things only the person can fix.
 * `env` is for tests only.
 */
export function NotificationsCard({ role, env }: { role: 'owner' | 'staff' | 'technician'; env?: PushEnv }) {
  const notifications = useNotifications(env)
  const { state, busy, message, error } = notifications

  return (
    <section aria-labelledby="notifications-heading" className="mb-6 flex max-w-sm flex-col gap-3 rounded-xl border p-4">
      <h2 id="notifications-heading" className="text-lg font-semibold">
        Notifications
      </h2>
      <p className="text-base text-muted-foreground">{intro(role)}</p>

      {state === 'loading' ? <p className="text-base">Checking this phone…</p> : null}
      {state === 'unsupported' ? <p className="text-base font-medium">This browser can&apos;t show notifications. Try the latest Chrome (Android) or Safari (iPhone).</p> : null}
      {state === 'install-first' ? (
        <p className="text-base font-medium">
          On an iPhone, notifications only work for the app on your Home Screen. Tap Share, then Add to Home Screen. Then open the app from the Home Screen and come
          back here.
        </p>
      ) : null}
      {state === 'update-ios' ? <p className="text-base font-medium">Notifications on an iPhone need iOS 16.4 or newer. Update your iPhone, then come back here.</p> : null}
      {state === 'server-off' ? <p className="text-base font-medium">Notifications are not switched on for this app yet. Ask whoever looks after it.</p> : null}
      {state === 'error' ? (
        <>
          <p className="text-base font-medium">We couldn&apos;t check notifications. Check your connection and try again.</p>
          <Button variant="outline" size="lg" onClick={notifications.retry}>
            Try again
          </Button>
        </>
      ) : null}
      {state === 'blocked' ? (
        <p className="text-base font-medium">
          Notifications are blocked for this app. On an iPhone, open Settings, then Notifications, then Pest Control. On Android, press and hold the app icon, then App info,
          then Notifications. Then come back here.
        </p>
      ) : null}

      {state === 'off' ? (
        <Button size="lg" disabled={busy !== null} onClick={() => void notifications.turnOn()}>
          <Bell aria-hidden />
          {busy === 'on' ? 'Turning on…' : 'Turn on notifications'}
        </Button>
      ) : null}
      {state === 'on' ? (
        <>
          <p className="text-base font-medium">Notifications are on for this phone.</p>
          <Button variant="outline" size="lg" disabled={busy !== null} onClick={() => void notifications.sendTest()}>
            {busy === 'test' ? 'Sending…' : 'Send a test notification'}
          </Button>
          <Button variant="secondary" size="lg" disabled={busy !== null} onClick={() => void notifications.turnOff()}>
            <BellOff aria-hidden />
            {busy === 'off' ? 'Turning off…' : 'Turn off'}
          </Button>
        </>
      ) : null}

      {message ? (
        <p role="status" className="rounded-lg bg-success-soft p-3 text-base font-medium text-success">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-base font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  )
}
