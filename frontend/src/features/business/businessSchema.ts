import { z } from 'zod'

import { cleanPhone } from '@/lib/phone'

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const text = (max: number) => z.string().max(max, `Use at most ${max} characters.`).refine((v) => !CONTROL.test(v), 'That contains a character that cannot be saved.')

export const MAX_NAME = 100
export const MAX_ADDRESS = 300
export const MAX_TERMS = 1000
export const MAX_UPI = 100

/** The same limits as the server. The phone, the UPI id, the address and the terms may be left empty. */
export const businessSchema = z.object({
  name: text(MAX_NAME).pipe(z.string().trim().min(1, 'Enter the business name.')),
  phone: z
    .string()
    .transform(cleanPhone)
    .pipe(z.string().regex(/^(\+?[0-9]{5,15})?$/, 'Enter a phone number with 5 to 15 digits, or leave it empty. Spaces and dashes are fine.')),
  address: text(MAX_ADDRESS),
  upiId: z
    .string()
    .max(MAX_UPI, `Use at most ${MAX_UPI} characters.`)
    .transform((v) => v.trim())
    .pipe(z.string().regex(/^([A-Za-z0-9._-]{2,64}@[A-Za-z0-9]{2,64})?$/, 'A UPI id looks like name@bank.')),
  warrantyTerms: text(MAX_TERMS),
})

export type BusinessFormInput = z.input<typeof businessSchema>
export type BusinessFormValues = z.output<typeof businessSchema>
