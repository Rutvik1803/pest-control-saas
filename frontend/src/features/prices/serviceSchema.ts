import { z } from 'zod'

import { fromHundredths, toHundredths } from '@/lib/decimal'

import { PEST_TYPES } from './api'

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** The same limits as the server (and its database): a rate of 0 to 1,000 rupees per square foot, 2 decimals, 0 to 120 months. */
export const MAX_RATE_HUNDREDTHS = 100_000n
export const MAX_WARRANTY_MONTHS = 120

export const serviceSchema = z.object({
  name: z
    .string()
    .max(100, 'Use at most 100 characters.')
    .refine((v) => !CONTROL.test(v), 'That contains a character that cannot be saved.')
    .pipe(z.string().trim().min(1, 'Enter the name of the service.')),
  pestType: z.enum(PEST_TYPES.map((p) => p.value) as [string, ...string[]], { error: 'Choose what it treats.' }),
  rate: z
    .string()
    .transform((v) => toHundredths(v))
    .pipe(
      z
        .bigint({ error: 'Enter a rate such as 2.50 (up to 2 decimals, no commas).' })
        .nullable()
        .refine((v) => v !== null, 'Enter a rate such as 2.50 (up to 2 decimals, no commas).')
        .refine((v) => v === null || v <= MAX_RATE_HUNDREDTHS, 'The rate can be at most ₹1,000 per sq ft.'),
    )
    .transform((v) => fromHundredths(v as bigint)),
  warrantyMonths: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, 'Enter whole months, for example 24. Use 0 for no warranty.')
    .transform(Number)
    .pipe(z.number().max(MAX_WARRANTY_MONTHS, 'The warranty can be at most 120 months.')),
  isActive: z.boolean(),
})

export type ServiceFormInput = z.input<typeof serviceSchema>
export type ServiceFormValues = z.output<typeof serviceSchema>
