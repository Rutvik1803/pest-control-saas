import { z } from 'zod'

/** The same minimum as the server (10). The server also refuses common passwords and ones containing the phone number. */
export const MIN_PASSWORD_LENGTH = 10

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.').max(200, 'That password is too long.'),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`).max(200, 'That password is too long.'),
    confirmPassword: z.string().min(1, 'Type the new password again.'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'The two new passwords do not match.' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a password that is different from your current one.' })

export type ChangePasswordValues = z.infer<typeof changePasswordSchema>
