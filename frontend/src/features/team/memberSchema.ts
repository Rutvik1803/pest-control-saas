import { z } from 'zod'

import { toHundredths } from '@/lib/decimal'
import { cleanPhone } from '@/lib/phone'

import { passwordProblem } from './password'

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** The server's own limit for pay per job: ₹10,00,000 (7 digits and 2 decimals). */
export const MAX_PAY_HUNDREDTHS = 100_000_000n
export const PAY_PROBLEM = 'Enter the pay in rupees, for example 500 or 500.50 (at most ₹10,00,000, 2 decimals, no commas).'

/**
 * The problems that depend on more than one field (the pay depends on the role, the password on the phone number). Kept as one
 * function so the form can show them at the same moment as the problems with single fields: a schema-level check is skipped
 * while any single field is wrong, which would make the person fix things in several rounds.
 */
export function crossFieldProblems(v: { role: string; phone: string; jobPay: string; password: string }): { jobPay?: string; password?: string } {
  const out: { jobPay?: string; password?: string } = {}
  if (v.role === 'technician') {
    const pay = toHundredths(v.jobPay)
    if (pay === null || pay > MAX_PAY_HUNDREDTHS) out.jobPay = PAY_PROBLEM
  }
  const problem = passwordProblem(v.password, cleanPhone(v.phone))
  if (problem) out.password = problem
  return out
}

export const memberSchema = z
  .object({
    name: z
      .string()
      .max(100, 'Use at most 100 characters.')
      .refine((v) => !CONTROL.test(v), 'That contains a character that cannot be saved.')
      .pipe(z.string().trim().min(1, 'Enter their name.')),
    phone: z
      .string()
      .transform(cleanPhone)
      .pipe(z.string().regex(/^\+?[0-9]{5,15}$/, 'Enter a phone number with 5 to 15 digits. Spaces and dashes are fine.')),
    role: z.enum(['staff', 'technician'], { error: 'Choose what they do.' }),
    jobPay: z.string(),
    password: z.string(),
  })
  .superRefine((v, ctx) => {
    for (const [path, message] of Object.entries(crossFieldProblems(v))) ctx.addIssue({ code: 'custom', path: [path], message })
  })

export type MemberFormInput = z.input<typeof memberSchema>
export type MemberFormValues = z.output<typeof memberSchema>
