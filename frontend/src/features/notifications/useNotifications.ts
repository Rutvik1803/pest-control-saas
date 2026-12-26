import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { ApiError } from '@/api/client'
import { useOneAtATime } from '@/lib/useOneAtATime'

import { fetchPushConfig, forgetSubscription, saveSubscription, sendTestNotification } from './api'
import { availability, browserEnv, isSubscribed, turnOff, turnOn, type PushEnv } from './browserPush'

/**
 * loading: still finding out.  unsupported / install-first / update-ios: this phone cannot (and why).  server-off: the server has no
 * push keys yet.  error: the question to the server failed.  blocked: the person said no in the phone's settings.  off / on: the choice.
 */
export type NotificationsState = 'loading' | 'unsupported' | 'install-first' | 'update-ios' | 'server-off' | 'error' | 'blocked' | 'off' | 'on'

function sentence(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  return error.status === 401 ? null : error.message // 401: the session ended, and the app is already taking the person to sign in
}

/** The notifications choice for this phone, and the three things a person can do about it. `injected` is for tests only. */
export function useNotifications(injected?: PushEnv) {
  const env = useMemo(() => injected ?? browserEnv(), [injected])
  const available = availability(env)
  const config = useQuery({ queryKey: ['push-config'], queryFn: fetchPushConfig, enabled: available === 'ok', staleTime: 60_000 })
  const [subscribed, setSubscribed] = useState<boolean | null>(null)
  const [permission, setPermission] = useState<NotificationPermission>(() => (available === 'ok' ? env.permission() : 'default'))
  const [busy, setBusy] = useState<'on' | 'off' | 'test' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lock = useOneAtATime()

  useEffect(() => {
    let cancelled = false
    void isSubscribed(env).then((answer) => {
      if (!cancelled) setSubscribed(answer)
    })
    return () => {
      cancelled = true
    }
  }, [env])

  let state: NotificationsState
  if (available !== 'ok') state = available
  else if (config.isError) state = 'error'
  else if (config.isPending || subscribed === null) state = 'loading'
  else if (!config.data.enabled) state = 'server-off'
  else if (permission === 'denied') state = 'blocked'
  else state = subscribed ? 'on' : 'off'

  async function run(kind: 'on' | 'off' | 'test', work: () => Promise<void>) {
    if (!lock.start()) return
    setBusy(kind)
    setMessage(null)
    setError(null)
    try {
      await work()
    } catch (problem) {
      setError(sentence(problem))
    } finally {
      lock.finish()
      setBusy(null)
    }
  }

  return {
    state, busy, message, error,
    retry: () => void config.refetch(),
    turnOn: () =>
      run('on', async () => {
        const key = config.data?.public_key
        if (!key) return setError('Notifications are not set up on the server yet.')
        const result = await turnOn(env, key, saveSubscription)
        setPermission(env.permission())
        if (result.ok) {
          setSubscribed(true)
          setMessage('Notifications are on for this phone.')
        } else if (result.reason === 'failed') {
          setError("We couldn't turn notifications on. Close the app, open it again, and try once more.")
        } else if (env.permission() !== 'denied') {
          setError('Notifications were not turned on. You can try again.') // the question was closed without an answer
        }
      }),
    turnOff: () =>
      run('off', async () => {
        await turnOff(env, forgetSubscription, true)
        setSubscribed(false)
        setMessage('Notifications are off for this phone.')
      }),
    sendTest: () =>
      run('test', async () => {
        const reached = await sendTestNotification()
        if (reached > 0) setMessage('Test sent. It should appear on this phone in a few seconds.')
        else setError("The test was sent, but this phone did not take it. Try turning notifications off and on again.")
      }),
  }
}
