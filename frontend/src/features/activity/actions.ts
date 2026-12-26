import { formatRupees } from '@/lib/format'

import type { AuditEntry } from './api'

/** Every kind of entry the server writes, in the words an owner would use, grouped for the filter. Keep in step with the backend (a test checks it). */
export const ACTION_GROUPS: { group: string; actions: [string, string][] }[] = [
  { group: 'Sign-ins and security', actions: [['login_success', 'Signed in'], ['login_failed', 'Wrong password tried'], ['account_locked', 'Account locked'], ['password_changed', 'Own password changed'], ['password_change_failed', 'Wrong current password given'], ['password_reset', 'Password set for a team member']] },
  { group: 'Team', actions: [['user_created', 'Team member added'], ['user_deactivated', 'Access switched off'], ['user_reactivated', 'Access switched on'], ['technician_pay_changed', 'Technician pay changed']] },
  { group: 'Customers', actions: [['customer_created', 'Customer added'], ['customer_updated', 'Customer changed'], ['customer_opted_out', 'WhatsApp stopped for a customer'], ['customer_erased', 'Customer erased']] },
  { group: 'Jobs and photos', actions: [['job_created', 'Quote or job made'], ['job_updated', 'Job changed'], ['job_completed', 'Job finished'], ['job_cancelled', 'Job cancelled'], ['job_confirmed', 'Visit confirmed'], ['job_unconfirmed', 'Confirmation undone'], ['photo_added', 'Photo added'], ['photo_deleted', 'Photo deleted']] },
  { group: 'Money', actions: [['invoice_created', 'Bill made'], ['invoice_paid', 'Payment recorded'], ['invoice_payment_undone', 'Payment undone'], ['technician_paid', 'Technician paid'], ['payout_voided', 'Payout cancelled'], ['job_pay_corrected', 'Job pay corrected']] },
  { group: 'WhatsApp reminders', actions: [['reminder_sent', 'Reminder sent'], ['reminder_skipped', 'Reminder skipped'], ['reminder_reopened', 'Reminder put back']] },
  { group: 'Notifications', actions: [['push_enabled', 'Notifications turned on for a phone'], ['push_disabled', 'Notifications turned off for a phone']] },
  { group: 'Settings and prices', actions: [['business_updated', 'Business details changed'], ['reminder_settings_updated', 'Reminder wording or timing changed'], ['service_created', 'Service added'], ['service_updated', 'Service changed'], ['service_rate_changed', 'Price changed']] },
]

export const KNOWN_ACTIONS: string[] = ACTION_GROUPS.flatMap((g) => g.actions.map(([value]) => value))
export const isKnownAction = (action: string): boolean => KNOWN_ACTIONS.includes(action)

type Detail = Record<string, unknown>
const text = (detail: Detail, key: string): string => (typeof detail[key] === 'string' ? (detail[key] as string) : '')
const whole = (detail: Detail, key: string): number | null => (typeof detail[key] === 'number' && Number.isInteger(detail[key]) ? (detail[key] as number) : null)
const money = (detail: Detail, key: string): string => formatRupees(text(detail, key))
const plural = (n: number | null, one: string, many = `${one}s`): string => (n === null ? '' : `${n} ${n === 1 ? one : many}`)

const FIELD_WORDS: Record<string, string> = {
  name: 'name', phone: 'phone', address: 'address', upi_id: 'UPI id', warranty_terms: 'warranty terms',
  confirmation_text: 'visit confirmation message', warranty_text: 'warranty message', followup_text: 'check-in message', payment_text: 'payment message',
  warranty_lead_days: 'warranty lead days', followup_days: 'check-in days', payment_days: 'payment days', country_code: 'country code',
}
function fieldList(detail: Detail): string {
  const fields = Array.isArray(detail['fields']) ? (detail['fields'] as unknown[]).filter((f): f is string => typeof f === 'string') : []
  return fields.length ? ` (${fields.map((f) => FIELD_WORDS[f] ?? f.replaceAll('_', ' ')).join(', ')})` : ''
}

/** What an entry was about, as a link inside the app when there is somewhere to go. */
function aboutLink(entry: AuditEntry): { to: string; label: string } | null {
  const id = entry.entity_id
  const detail = entry.detail as Detail
  switch (entry.entity) {
    case 'customer': return id === null ? null : { to: `/customers/${id}`, label: `Customer ${id}` }
    case 'job': return id === null ? null : { to: `/jobs/${id}`, label: `Job ${id}` }
    case 'invoice': return id === null ? null : { to: `/money/bills/${id}`, label: `Bill ${id}` }
    case 'user': return id === null ? null : { to: `/more/team/${id}`, label: `Team member ${id}` }
    case 'payout': return id === null ? null : { to: `/money/payouts/${id}`, label: `Payout receipt ${id}` }
    case 'service': return id === null ? null : { to: `/prices/${id}/edit`, label: `Service ${id}` }
    case 'photo': {
      const job = whole(detail, 'job')
      return job === null ? null : { to: `/jobs/${job}`, label: `Job ${job}` }
    }
    case 'business': return entry.action === 'business_updated' ? { to: '/more/business', label: 'Business details' } : entry.action === 'reminder_settings_updated' ? { to: '/more/reminders/settings', label: 'Reminder wording' } : null
    default: return null
  }
}

/** One log entry as a sentence, and a link to what it was about. Built from plain text only; nothing here becomes markup. */
export function describeEntry(entry: AuditEntry): { sentence: string; link: { to: string; label: string } | null } {
  const who = entry.user?.name ?? 'Someone'
  const d = entry.detail as Detail
  const link = aboutLink(entry)
  const sentence = ((): string => {
    switch (entry.action) {
      case 'login_success': return `${who} signed in.`
      case 'login_failed': return `A wrong password was tried for ${who}'s account.`
      case 'account_locked': return `${who}'s account was locked after too many wrong passwords.`
      case 'password_changed': return `${who} changed their own password.`
      case 'password_change_failed': return `${who} gave the wrong current password when changing their password.`
      case 'password_reset': return `${who} set a new password for a team member.`
      case 'user_created': return `${who} added a team member.`
      case 'user_deactivated': return `${who} switched off a team member's access.`
      case 'user_reactivated': return `${who} switched a team member's access back on.`
      case 'technician_pay_changed': return `${who} changed a technician's pay per job from ${money(d, 'from')} to ${money(d, 'to')}.`
      case 'customer_created': return `${who} added a customer.`
      case 'customer_updated': return `${who} changed a customer's details.`
      case 'customer_opted_out': return `${who} stopped WhatsApp messages to a customer.`
      case 'customer_erased': return `${who} erased a customer's personal data${whole(d, 'jobs') !== null ? ` (${plural(whole(d, 'jobs'), 'job')} cleared, ${plural(whole(d, 'photos') ?? 0, 'photo')} deleted)` : ''}.`
      case 'job_created': return `${who} made a ${text(d, 'status') === 'quoted' ? 'quote' : 'job'}.`
      case 'job_updated': return `${who} changed a job.`
      case 'job_completed': return `${who} finished a job.`
      case 'job_cancelled': return `${who} cancelled a job.`
      case 'job_confirmed': return `${who} recorded that the customer confirmed the visit.`
      case 'job_unconfirmed': return `${who} undid a visit confirmation.`
      case 'push_enabled': return `${who} turned on notifications for a phone.`
      case 'push_disabled': return `${who} turned off notifications for a phone.`
      case 'photo_added': return `${who} added a photo to a job.`
      case 'photo_deleted': return `${who} deleted a photo from a job.`
      case 'invoice_created': return `${who} made bill ${text(d, 'number') || ''}`.trimEnd() + '.'
      case 'invoice_paid': return `${who} recorded a payment${text(d, 'method') ? ` (${text(d, 'method')})` : ''}.`
      case 'invoice_payment_undone': return `${who} undid a payment.`
      case 'technician_paid': return `${who} paid a technician ${money(d, 'total')} for ${plural(whole(d, 'jobs'), 'job') || 'some jobs'}${text(d, 'receipt') ? ` (receipt ${text(d, 'receipt')})` : ''}.`
      case 'payout_voided': return `${who} cancelled a technician payout${text(d, 'receipt') ? ` (receipt ${text(d, 'receipt')})` : ''}.`
      case 'job_pay_corrected': return `${who} corrected a job's technician pay from ${money(d, 'from')} to ${money(d, 'to')}.`
      case 'reminder_sent': return `${who} marked a WhatsApp reminder as sent.`
      case 'reminder_skipped': return `${who} skipped a WhatsApp reminder.`
      case 'reminder_reopened': return `${who} put a WhatsApp reminder back to send.`
      case 'business_updated': return `${who} changed the business details${fieldList(d)}.`
      case 'reminder_settings_updated': return `${who} changed the reminder wording or timing${fieldList(d)}.`
      case 'service_created': return `${who} added a service${text(d, 'rate') ? ` at ${formatRupees(text(d, 'rate'))} per sq ft` : ''}.`
      case 'service_updated': return `${who} changed a service.`
      case 'service_rate_changed': return `${who} changed a service's price from ${money(d, 'from')} to ${money(d, 'to')} per sq ft.`
      // A kind of entry this screen does not know yet is still shown, in plain words, rather than hidden.
      default: return `${who}: ${entry.action.replaceAll('_', ' ')}.`
    }
  })()
  return { sentence, link }
}
