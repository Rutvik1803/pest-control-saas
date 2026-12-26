import { forgetSubscription } from './api'
import { browserEnv, turnOff } from './browserPush'

/** How long signing out waits for this: it must never keep a person from signing out. */
export const CLEANUP_LIMIT_MS = 2500

/**
 * Before signing out, switch notifications off for THIS phone, so the next person to use it is not sent the previous person's
 * messages (a job assigned to them, shown on the lock screen). It runs while still signed in, because telling the server needs that.
 * Any problem is ignored: signing out always goes ahead.
 */
export async function switchOffThisPhone(): Promise<void> {
  try {
    await Promise.race([
      turnOff(browserEnv(), forgetSubscription, false),
      new Promise<void>((resolve) => setTimeout(resolve, CLEANUP_LIMIT_MS)),
    ])
  } catch {
    // signing out is more important than this
  }
}
