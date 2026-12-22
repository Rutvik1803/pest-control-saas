import type { Reminder, ReminderKind } from './api'

/** The ways of looking at reminders. Each is just a combination of the server's own filters. */
export const REMINDER_VIEWS = ['send', 'upcoming', 'sent', 'skipped'] as const
export type ReminderView = (typeof REMINDER_VIEWS)[number]
export const DEFAULT_VIEW: ReminderView = 'send'

export const VIEW_LABELS: Record<ReminderView, string> = { send: 'To send', upcoming: 'Coming up', sent: 'Sent', skipped: 'Skipped' }

export const VIEW_HELP: Record<ReminderView, string> = {
  send: 'Messages due now. Tap Open in WhatsApp, press Send there, then come back and tap I sent it.',
  upcoming: 'Messages that are not due yet.',
  sent: 'Messages you have sent, newest first.',
  skipped: 'Messages you decided not to send.',
}

export const VIEW_EMPTY: Record<ReminderView, string> = {
  send: 'Nothing to send right now.',
  upcoming: 'Nothing coming up.',
  sent: 'Nothing sent yet.',
  skipped: 'Nothing skipped.',
}

/** What the server is asked for, for each view. */
export const VIEW_FILTERS: Record<ReminderView, { status: Reminder['status']; when: 'due' | 'upcoming' | 'all' }> = {
  send: { status: 'pending', when: 'due' },
  upcoming: { status: 'pending', when: 'upcoming' },
  sent: { status: 'sent', when: 'all' },
  skipped: { status: 'skipped', when: 'all' },
}

export const KIND_LABELS: Record<ReminderKind, string> = {
  job_confirmation: 'Visit confirmation',
  warranty_expiry: 'Warranty ending',
  followup: 'Check-in after the visit',
  payment_due: 'Payment reminder',
}

/** Reads ?view= from the address safely: anything unexpected falls back to the default instead of failing. */
export function readView(params: URLSearchParams): ReminderView {
  const raw = params.get('view') ?? ''
  return (REMINDER_VIEWS as readonly string[]).includes(raw) ? (raw as ReminderView) : DEFAULT_VIEW
}

/** Writes the view back to the address, leaving it out when it is the default. */
export function writeView(view: ReminderView): URLSearchParams {
  const params = new URLSearchParams()
  if (view !== DEFAULT_VIEW) params.set('view', view)
  return params
}
