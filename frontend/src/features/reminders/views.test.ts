import { describe, expect, it } from 'vitest'

import { DEFAULT_VIEW, KIND_LABELS, readView, REMINDER_VIEWS, VIEW_EMPTY, VIEW_FILTERS, VIEW_HELP, VIEW_LABELS, writeView } from './views'

describe('the reminder views', () => {
  it('has four, each with words for the label, the help and the empty state', () => {
    expect(REMINDER_VIEWS).toEqual(['send', 'upcoming', 'sent', 'skipped'])
    for (const view of REMINDER_VIEWS) {
      expect(VIEW_LABELS[view]).not.toBe('')
      expect(VIEW_HELP[view]).not.toBe('')
      expect(VIEW_EMPTY[view]).not.toBe('')
    }
  })
  it('asks the server for exactly what each view means', () => {
    expect(VIEW_FILTERS).toEqual({
      send: { status: 'pending', when: 'due' },
      upcoming: { status: 'pending', when: 'upcoming' },
      sent: { status: 'sent', when: 'all' },
      skipped: { status: 'skipped', when: 'all' },
    })
  })
  it('names every kind of reminder in plain words', () => {
    expect(KIND_LABELS).toEqual({ job_confirmation: 'Visit confirmation', warranty_expiry: 'Warranty ending', followup: 'Check-in after the visit', payment_due: 'Payment reminder' })
  })
  it('starts on what is to be sent', () => {
    expect(DEFAULT_VIEW).toBe('send')
    expect(readView(new URLSearchParams(''))).toBe('send')
  })
  it.each(['send', 'upcoming', 'sent', 'skipped'])('reads ?view=%s', (view) => {
    expect(readView(new URLSearchParams(`view=${view}`))).toBe(view)
  })
  it.each(['', 'bogus', 'SENT', '<script>', 'send,sent', ' sent'])('falls back to the default for the odd address ?view=%s', (raw) => {
    expect(readView(new URLSearchParams({ view: raw }))).toBe('send')
  })
  it('writes nothing for the default, and the view otherwise', () => {
    expect(writeView('send').toString()).toBe('')
    expect(writeView('sent').toString()).toBe('view=sent')
  })
})
