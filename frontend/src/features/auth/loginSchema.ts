import { z } from 'zod'

/**
 * Friendly checks in the browser, so a typo is caught before a request is sent. The backend stays the real judge:
 * it applies the same limits and answers every failure with one generic message. We deliberately do not enforce a
 * password length here, because that would reveal our password rules to someone who is only guessing.
 */
export const loginSchema = z.object({
  phone: z.string().trim().min(5, 'Enter your phone number.').max(20, 'That phone number is too long.'),
  password: z.string().min(1, 'Enter your password.').max(200, 'That password is too long.'),
})

export type LoginValues = z.infer<typeof loginSchema>
