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
