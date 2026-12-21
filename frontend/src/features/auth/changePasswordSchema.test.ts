import { describe, expect, it } from 'vitest'

import { changePasswordSchema } from './changePasswordSchema'

const messages = (v: unknown) => {
  const r = changePasswordSchema.safeParse(v)
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
}
const good = { currentPassword: 'old password here', newPassword: 'a much better one', confirmPassword: 'a much better one' }

describe('change password rules', () => {
  it('accepts a good change', () => {
    expect(messages(good)).toEqual([])
  })
  it('needs at least 10 characters (the same as the server)', () => {
    expect(messages({ ...good, newPassword: 'short1234', confirmPassword: 'short1234' })).toContain('newPassword: Use at least 10 characters.')
    expect(messages({ ...good, newPassword: '1234567890', confirmPassword: '1234567890' })).toEqual([])
  })
  it('refuses a confirmation that does not match', () => {
    expect(messages({ ...good, confirmPassword: 'something else entirely' })).toContain('confirmPassword: The two new passwords do not match.')
  })
  it('refuses a new password equal to the current one', () => {
    const same = 'exactly the same!'
    expect(messages({ currentPassword: same, newPassword: same, confirmPassword: same })).toContain(
      'newPassword: Choose a password that is different from your current one.',
    )
  })
  it('asks for every field', () => {
    const all = messages({ currentPassword: '', newPassword: '', confirmPassword: '' }).join(' | ')
    expect(all).toMatch(/Enter your current password/)
    expect(all).toMatch(/at least 10 characters/)
    expect(all).toMatch(/Type the new password again/)
  })
  it('caps length like the server (200)', () => {
    const long = 'x'.repeat(201)
    expect(messages({ currentPassword: 'a', newPassword: long, confirmPassword: long }).join()).toMatch(/too long/)
  })
})
