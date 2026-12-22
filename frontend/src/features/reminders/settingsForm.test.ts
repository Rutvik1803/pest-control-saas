import { describe, expect, it } from 'vitest'

import type { ReminderSettings } from './api'
import { buildSettingsPatch, inputFromSettings, MAX_TEXT, settingsProblems, unknownBlanks } from './settingsForm'

const ALLOWED = ['{customer_name}', '{business_name}', '{date}', '{service}', '{expires_on}', '{amount}', '{invoice_number}']
const SETTINGS: ReminderSettings = {
  confirmation_text: 'Hello {customer_name}, visit on {date}.', warranty_text: 'Warranty for {service} ends {expires_on}.', warranty_lead_days: 30,
  followup_text: 'Is everything fine, {customer_name}?', followup_days: 0, payment_text: 'Invoice {invoice_number} for {amount} is unpaid.', payment_days: 0, country_code: '91',
  placeholders: ALLOWED, confirmation_preview: '', warranty_preview: '', followup_preview: '', payment_preview: '',
}

describe('unknownBlanks', () => {
  it('finds nothing in a message that only uses blanks the server fills in', () => {
    expect(unknownBlanks('Hello {customer_name}, {business_name} on {date} for {service}', ALLOWED)).toEqual([])
  })
  it('lists the blanks that are not known, once each, sorted', () => {
    expect(unknownBlanks('Hi {name} {customer_name} {phone} {name}', ALLOWED)).toEqual(['name', 'phone'])
  })
  it('ignores braces that are not a blank (empty, with a number, with a space)', () => {
    expect(unknownBlanks('{} {1} {a b} { }', ALLOWED)).toEqual([])
  })
  it('works for Gujarati text with blanks', () => {
    expect(unknownBlanks('નમસ્તે {customer_name}, તમારી મુલાકાત {date} ના રોજ છે. {oops}', ALLOWED)).toEqual(['oops'])
  })
})

describe('settingsProblems', () => {
  const ok = inputFromSettings(SETTINGS)
  it('finds nothing wrong with the settings as they are', () => {
    expect(settingsProblems(ok, ALLOWED)).toEqual({})
  })
  it('refuses a blank message, and points to the built-in wording', () => {
    expect(settingsProblems({ ...ok, confirmationText: '   ' }, ALLOWED).confirmationText).toBe('Write the message, or use the built-in wording.')
  })
  it('refuses a message that is too long, and accepts exactly the limit', () => {
    expect(settingsProblems({ ...ok, paymentText: 'x'.repeat(MAX_TEXT) }, ALLOWED).paymentText).toBeUndefined()
    expect(settingsProblems({ ...ok, paymentText: 'x'.repeat(MAX_TEXT + 1) }, ALLOWED).paymentText).toBe('Use at most 600 characters.')
  })
  it('refuses a hidden control character', () => {
    expect(settingsProblems({ ...ok, followupText: 'bad\u0000text' }, ALLOWED).followupText).toBe('That contains a character that cannot be saved.')
  })
  it('names an unknown blank and lists the ones that can be used', () => {
    const problem = settingsProblems({ ...ok, warrantyText: 'Hello {name}' }, ALLOWED).warrantyText
    expect(problem).toContain('Unknown blank: {name}.')
    expect(problem).toContain('{customer_name}')
  })
  it('says "blanks" for more than one', () => {
    expect(settingsProblems({ ...ok, warrantyText: '{a} {b}' }, ALLOWED).warrantyText).toContain('Unknown blanks: {a}, {b}.')
  })
  it.each([['0', true], ['1', false], ['30', false], ['365', false], ['366', true], ['-1', true], ['1.5', true], ['', true], ['abc', true], ['1e2', true]])('warranty lead days %j: problem is %s', (value, problem) => {
    expect(settingsProblems({ ...ok, warrantyLeadDays: value }, ALLOWED).warrantyLeadDays !== undefined).toBe(problem)
  })
  it.each([['0', false], ['7', false], ['365', false], ['366', true], ['-1', true], ['', true]])('check-in and payment days %j: problem is %s', (value, problem) => {
    expect(settingsProblems({ ...ok, followupDays: value }, ALLOWED).followupDays !== undefined).toBe(problem)
    expect(settingsProblems({ ...ok, paymentDays: value }, ALLOWED).paymentDays !== undefined).toBe(problem)
  })
  it.each([['91', false], ['1', false], ['971', false], ['', true], ['9111', true], ['+91', true], ['ab', true]])('country code %j: problem is %s', (value, problem) => {
    expect(settingsProblems({ ...ok, countryCode: value }, ALLOWED).countryCode !== undefined).toBe(problem)
  })
})

describe('buildSettingsPatch', () => {
  const ok = inputFromSettings(SETTINGS)
  it('is empty when nothing changed, even with spaces added around a message', () => {
    expect(buildSettingsPatch(SETTINGS, ok)).toEqual({})
    expect(buildSettingsPatch(SETTINGS, { ...ok, confirmationText: `  ${SETTINGS.confirmation_text}  ` })).toEqual({})
  })
  it('sends only what changed, trimmed, with numbers as numbers', () => {
    expect(buildSettingsPatch(SETTINGS, { ...ok, confirmationText: '  Namaste {customer_name}  ', followupDays: '7', warrantyLeadDays: '45' })).toEqual({
      confirmation_text: 'Namaste {customer_name}', followup_days: 7, warranty_lead_days: 45,
    })
  })
  it('can turn the extras off again (0 days)', () => {
    expect(buildSettingsPatch({ ...SETTINGS, followup_days: 7, payment_days: 3 }, { ...ok, followupDays: '0', paymentDays: '0' })).toEqual({ followup_days: 0, payment_days: 0 })
  })
  it('sends a changed country code', () => {
    expect(buildSettingsPatch(SETTINGS, { ...ok, countryCode: '971' })).toEqual({ country_code: '971' })
  })
  it('sends Gujarati and Hindi wording as it is', () => {
    expect(buildSettingsPatch(SETTINGS, { ...ok, paymentText: 'નમસ્તે {customer_name}, बिल {invoice_number}' })).toEqual({ payment_text: 'નમસ્તે {customer_name}, बिल {invoice_number}' })
  })
})
