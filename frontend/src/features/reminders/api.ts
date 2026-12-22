import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Reminder = components['schemas']['ReminderOut']
export type ReminderKind = Reminder['kind']

/** The server returns reminders 50 at a time, soonest first. */
export const REMINDERS_PAGE_SIZE = 50

type Listing = { status: 'pending' | 'sent' | 'skipped'; when: 'due' | 'upcoming' | 'all' }

export function listReminders(params: Listing & { offset: number; signal?: AbortSignal }): Promise<Reminder[]> {
  return unwrap(
    client.GET('/reminders', {
      params: { query: { status: params.status, when: params.when, limit: REMINDERS_PAGE_SIZE, offset: params.offset } },
      signal: params.signal,
    }),
  )
}

/** "I sent it": after the person tapped Send in WhatsApp. Nothing is sent by the app, and pressing it twice is safe on the server. */
export function markSent(id: number): Promise<Reminder> {
  return unwrap(client.POST('/reminders/{reminder_id}/sent', { params: { path: { reminder_id: id } } }))
}

/** For a reminder that should not be sent, for example the customer already confirmed by phone. */
export function skipReminder(id: number): Promise<Reminder> {
  return unwrap(client.POST('/reminders/{reminder_id}/skip', { params: { path: { reminder_id: id } } }))
}

/** Puts a sent or skipped reminder back to pending (a mistaken tap). */
export function reopenReminder(id: number): Promise<Reminder> {
  return unwrap(client.POST('/reminders/{reminder_id}/reopen', { params: { path: { reminder_id: id } } }))
}

export type ReminderSettings = components['schemas']['ReminderSettingsOut']
export type ReminderSettingsUpdate = components['schemas']['ReminderSettingsUpdate']

/** "The customer said STOP": flags the customer, skips all their waiting reminders, and makes none for them again. Sends nothing. */
export function optOutCustomer(reminderId: number): Promise<Reminder> {
  return unwrap(client.POST('/reminders/{reminder_id}/opt-out', { params: { path: { reminder_id: reminderId } } }))
}

/** The wording and timing of the messages, with previews of how each reads. Owner and staff can read; only the owner can change. */
export function getSettings(signal?: AbortSignal): Promise<ReminderSettings> {
  return unwrap(client.GET('/reminders/settings', { signal }))
}

/** Sends only what changed. A text sent as null goes back to the built-in wording. */
export function updateSettings(patch: ReminderSettingsUpdate): Promise<ReminderSettings> {
  return unwrap(client.PATCH('/reminders/settings', { body: patch }))
}
