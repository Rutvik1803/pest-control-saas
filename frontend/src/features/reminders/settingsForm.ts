import type { ReminderSettings, ReminderSettingsUpdate } from './api'

/** What is typed in the settings form: every number as text, exactly as typed. */
export type SettingsInput = {
  confirmationText: string
  warrantyText: string
  warrantyLeadDays: string
  followupText: string
  followupDays: string
  paymentText: string
  paymentDays: string
  countryCode: string
}

export const MAX_TEXT = 600

export function inputFromSettings(settings: ReminderSettings): SettingsInput {
  return {
    confirmationText: settings.confirmation_text,
    warrantyText: settings.warranty_text,
    warrantyLeadDays: String(settings.warranty_lead_days),
    followupText: settings.followup_text,
    followupDays: String(settings.followup_days),
    paymentText: settings.payment_text,
    paymentDays: String(settings.payment_days),
    countryCode: settings.country_code,
  }
}

const BLANK = /\{([A-Za-z_]+)\}/g // the same shape the server fills in
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** The {blanks} in a message that are not ones the server fills in. `allowed` is written like "{customer_name}". */
export function unknownBlanks(text: string, allowed: readonly string[]): string[] {
  const known = new Set(allowed.map((name) => name.replace(/^\{|\}$/g, '')))
  const found = new Set<string>()
  for (const match of text.matchAll(BLANK)) if (!known.has(match[1] as string)) found.add(match[1] as string)
  return [...found].sort()
}

export type Field = keyof SettingsInput

/** A sentence for each thing wrong, keyed by field. (The server checks everything again.) */
export function settingsProblems(input: SettingsInput, allowed: readonly string[]): Partial<Record<Field, string>> {
  const problems: Partial<Record<Field, string>> = {}
  const text = (field: 'confirmationText' | 'warrantyText' | 'followupText' | 'paymentText') => {
    const value = input[field]
    const unknown = unknownBlanks(value, allowed)
    if (value.trim() === '') problems[field] = 'Write the message, or use the built-in wording.'
    else if (value.length > MAX_TEXT) problems[field] = `Use at most ${MAX_TEXT} characters.`
    else if (CONTROL.test(value)) problems[field] = 'That contains a character that cannot be saved.'
    else if (unknown.length > 0) problems[field] = `Unknown ${unknown.length === 1 ? 'blank' : 'blanks'}: ${unknown.map((n) => `{${n}}`).join(', ')}. You can use: ${allowed.join(', ')}.`
  }
  text('confirmationText')
  text('warrantyText')
  text('followupText')
  text('paymentText')
  const days = (field: 'warrantyLeadDays' | 'followupDays' | 'paymentDays', min: number, message: string) => {
    const value = input[field].trim()
    if (!/^\d{1,3}$/.test(value) || Number(value) < min || Number(value) > 365) problems[field] = message
  }
  days('warrantyLeadDays', 1, 'Use a whole number of days from 1 to 365.')
  days('followupDays', 0, 'Use a whole number of days from 0 to 365 (0 is off).')
  days('paymentDays', 0, 'Use a whole number of days from 0 to 365 (0 is off).')
  if (!/^\d{1,3}$/.test(input.countryCode.trim())) problems.countryCode = 'Use 1 to 3 digits, for example 91 for India.'
  return problems
}

/** Only what changed, so a change made by someone else is never overwritten with a stale copy. Texts are compared trimmed. */
export function buildSettingsPatch(original: ReminderSettings, typed: SettingsInput): ReminderSettingsUpdate {
  const patch: ReminderSettingsUpdate = {}
  if (typed.confirmationText.trim() !== original.confirmation_text.trim()) patch.confirmation_text = typed.confirmationText.trim()
  if (typed.warrantyText.trim() !== original.warranty_text.trim()) patch.warranty_text = typed.warrantyText.trim()
  if (typed.followupText.trim() !== original.followup_text.trim()) patch.followup_text = typed.followupText.trim()
  if (typed.paymentText.trim() !== original.payment_text.trim()) patch.payment_text = typed.paymentText.trim()
  if (Number(typed.warrantyLeadDays) !== original.warranty_lead_days) patch.warranty_lead_days = Number(typed.warrantyLeadDays)
  if (Number(typed.followupDays) !== original.followup_days) patch.followup_days = Number(typed.followupDays)
  if (Number(typed.paymentDays) !== original.payment_days) patch.payment_days = Number(typed.paymentDays)
  if (typed.countryCode.trim() !== original.country_code) patch.country_code = typed.countryCode.trim()
  return patch
}
