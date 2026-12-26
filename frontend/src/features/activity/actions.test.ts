/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { ACTION_GROUPS, describeEntry, isKnownAction, KNOWN_ACTIONS } from './actions'
import type { AuditEntry } from './api'

const entry = (action: string, over: Partial<AuditEntry> = {}): AuditEntry => ({
  id: 1, created_at: '2026-12-22T10:00:00Z', action, entity: null, entity_id: null, detail: {}, ip: '203.0.113.7', user: { id: 1, name: 'Asha Patel' }, ...over,
})
const say = (action: string, over: Partial<AuditEntry> = {}) => describeEntry(entry(action, over)).sentence

describe('notifications in the log', () => {
  it('say who turned notifications on or off for a phone, in plain words, with no address or keys', () => {
    expect(say('push_enabled')).toBe('Asha Patel turned on notifications for a phone.')
    expect(say('push_disabled')).toBe('Asha Patel turned off notifications for a phone.')
    expect(isKnownAction('push_enabled') && isKnownAction('push_disabled')).toBe(true) // so the filter offers them
  })
})

describe('the list of actions', () => {
  it('has no action twice, and a label for each', () => {
    expect(new Set(KNOWN_ACTIONS).size).toBe(KNOWN_ACTIONS.length)
    for (const g of ACTION_GROUPS) for (const [value, label] of g.actions) expect(label.length, value).toBeGreaterThan(2)
  })
  it('knows its own actions and nothing else', () => {
    expect(isKnownAction('invoice_paid')).toBe(true)
    expect(isKnownAction('made_up')).toBe(false)
    expect(isKnownAction('')).toBe(false)
  })

  // The backend decides what is written to the log. If it starts writing a new kind of entry and this list is not updated, the
  // filter would not offer it (it would still be shown in the log, in plain words). This test stops the list from going stale.
  it('covers every action the backend writes', () => {
    const dir = join(import.meta.dirname, '..', '..', '..', '..', 'backend', 'app')
    const written = new Set<string>()
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.py'))) {
      for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
        if (!/\baudit\(|\baction=|record_failed_login\(|"job_confirmed" if confirmed/.test(line) || /^\s*def /.test(line)) continue
        for (const m of line.matchAll(/"([a-z]+(?:_[a-z]+)+)"/g)) written.add(m[1]!)
      }
    }
    for (const known of ['login_success', 'login_failed', 'account_locked', 'customer_erased', 'invoice_paid', 'job_confirmed', 'job_unconfirmed', 'reminder_sent']) expect(written.has(known), `the scan should have found ${known}`).toBe(true)
    expect(written.size).toBeGreaterThan(30)
    const unknown = [...written].filter((a) => !isKnownAction(a) && !['user_id', 'business_id', 'job_id', 'customer_id'].includes(a))
    expect(unknown).toEqual([])
  })
})

describe('describeEntry', () => {
  it('says who did what, in a sentence', () => {
    expect(say('login_success')).toBe('Asha Patel signed in.')
    expect(say('login_failed')).toBe("A wrong password was tried for Asha Patel's account.")
    expect(say('job_completed')).toBe('Asha Patel finished a job.')
    expect(say('invoice_payment_undone')).toBe('Asha Patel undid a payment.')
  })
  it('says "Someone" when the person is not known', () => {
    expect(say('login_success', { user: null })).toBe('Someone signed in.')
  })
  it('puts exact money in the sentence, in Indian grouping, from the server\'s text', () => {
    expect(say('technician_pay_changed', { detail: { from: '500.00', to: '1250.5' } })).toBe("Asha Patel changed a technician's pay per job from ₹500.00 to ₹1,250.50.")
    expect(say('technician_paid', { detail: { receipt: 'PAY-00003', jobs: 3, total: '123456.00' } })).toBe('Asha Patel paid a technician ₹1,23,456.00 for 3 jobs (receipt PAY-00003).')
    expect(say('technician_paid', { detail: { receipt: 'PAY-00004', jobs: 1, total: '500.00' } })).toBe('Asha Patel paid a technician ₹500.00 for 1 job (receipt PAY-00004).')
    expect(say('service_rate_changed', { detail: { from: '2.50', to: '3.00' } })).toBe("Asha Patel changed a service's price from ₹2.50 to ₹3.00 per sq ft.")
    expect(say('job_pay_corrected', { detail: { from: '0.00', to: '400' } })).toBe("Asha Patel corrected a job's technician pay from ₹0.00 to ₹400.00.")
  })
  it('never invents a number: a missing or odd amount shows a dash, not a made-up value', () => {
    expect(say('technician_pay_changed', { detail: {} })).toBe("Asha Patel changed a technician's pay per job from — to —.")
    expect(say('technician_pay_changed', { detail: { from: 5, to: null } })).toContain('from — to —')
    expect(say('technician_paid', { detail: { jobs: 'many' } })).toContain('for some jobs')
  })
  it('names the bill, the method and the fields that changed', () => {
    expect(say('invoice_created', { detail: { number: 'INV-00012' } })).toBe('Asha Patel made bill INV-00012.')
    expect(say('invoice_paid', { detail: { method: 'upi' } })).toBe('Asha Patel recorded a payment (upi).')
    expect(say('business_updated', { detail: { fields: ['phone', 'upi_id'] } })).toBe('Asha Patel changed the business details (phone, UPI id).')
    expect(say('reminder_settings_updated', { detail: { fields: ['confirmation_text', 'payment_days', 'odd_field'] } })).toBe('Asha Patel changed the reminder wording or timing (visit confirmation message, payment days, odd field).')
  })
  it('says what an erasure cleared', () => {
    expect(say('customer_erased', { detail: { jobs: 2, photos: 0 } })).toBe("Asha Patel erased a customer's personal data (2 jobs cleared, 0 photos deleted).")
    expect(say('customer_erased', { detail: {} })).toBe("Asha Patel erased a customer's personal data.")
  })
  it('tells a quote from a job', () => {
    expect(say('job_created', { detail: { status: 'quoted' } })).toBe('Asha Patel made a quote.')
    expect(say('job_created', { detail: { status: 'scheduled' } })).toBe('Asha Patel made a job.')
  })
  it('still shows a kind of entry it does not know, in plain words', () => {
    expect(say('something_new_happened')).toBe('Asha Patel: something new happened.')
  })
  it('puts text from the server into the sentence as plain text, never as anything else', () => {
    const hostile = '<img src=x onerror=alert(1)>'
    expect(say('login_success', { user: { id: 2, name: hostile } })).toBe(`${hostile} signed in.`)
    expect(say('invoice_created', { detail: { number: hostile } })).toContain(hostile)
  })

  describe('the link to what it was about', () => {
    const link = (over: Partial<AuditEntry>) => describeEntry(entry('x', over)).link
    it('goes to the right place for each kind of thing', () => {
      expect(link({ entity: 'customer', entity_id: 12 })).toEqual({ to: '/customers/12', label: 'Customer 12' })
      expect(link({ entity: 'job', entity_id: 7 })).toEqual({ to: '/jobs/7', label: 'Job 7' })
      expect(link({ entity: 'invoice', entity_id: 9 })).toEqual({ to: '/money/bills/9', label: 'Bill 9' })
      expect(link({ entity: 'user', entity_id: 3 })).toEqual({ to: '/more/team/3', label: 'Team member 3' })
      expect(link({ entity: 'payout', entity_id: 4 })).toEqual({ to: '/money/payouts/4', label: 'Payout receipt 4' })
      expect(link({ entity: 'service', entity_id: 2 })).toEqual({ to: '/prices/2/edit', label: 'Service 2' })
    })
    it('a photo leads to its job', () => {
      expect(link({ entity: 'photo', entity_id: 55, detail: { job: 7 } })).toEqual({ to: '/jobs/7', label: 'Job 7' })
      expect(link({ entity: 'photo', entity_id: 55, detail: {} })).toBeNull()
    })
    it('settings entries lead to their own page', () => {
      expect(describeEntry(entry('business_updated', { entity: 'business', entity_id: 3 })).link).toEqual({ to: '/more/business', label: 'Business details' })
      expect(describeEntry(entry('reminder_settings_updated', { entity: 'business', entity_id: 3 })).link).toEqual({ to: '/more/reminders/settings', label: 'Reminder wording' })
    })
    it('has no link when there is nothing to go to, and never builds one from odd text', () => {
      expect(link({ entity: null, entity_id: null })).toBeNull()
      expect(link({ entity: 'customer', entity_id: null })).toBeNull()
      expect(link({ entity: 'reminder', entity_id: 5 })).toBeNull()
      expect(link({ entity: '../../evil', entity_id: 5 })).toBeNull()
    })
  })
})
