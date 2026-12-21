import { z } from 'zod'

import { cleanPhone } from '@/lib/phone'

// Control characters (other than a line break or tab) have no place in a name or an address, and a NUL character
// would be refused by the server anyway. Saying so here is kinder than a server error.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const text = (max: number, tooLong: string) =>
  z.string().max(max, tooLong).refine((v) => !CONTROL.test(v), 'That contains a character that cannot be saved.')

export const customerSchema = z.object({
  name: text(100, 'Use at most 100 characters.').pipe(z.string().trim().min(1, 'Enter the customer\'s name.')),
  phone: z
    .string()
    .transform(cleanPhone)
    .pipe(z.string().regex(/^\+?[0-9]{5,15}$/, 'Enter a phone number with 5 to 15 digits. Spaces and dashes are fine.')),
  area: text(100, 'Use at most 100 characters.'),
  address: text(500, 'Use at most 500 characters.'),
  notes: text(2000, 'Use at most 2000 characters.'),
  whatsappOptOut: z.boolean(),
})

export type CustomerFormInput = z.input<typeof customerSchema>
export type CustomerFormValues = z.output<typeof customerSchema>
