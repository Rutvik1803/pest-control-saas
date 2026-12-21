import { describe, expect, it } from 'vitest'

import { loginSchema } from './loginSchema'

const check = (v: unknown) => loginSchema.safeParse(v)

describe('login form rules', () => {
  it('accepts a normal phone and password', () => {
    expect(check({ phone: '9876543210', password: 'correct horse battery' }).success).toBe(true)
  })

  it('trims spaces around the phone (the backend does the same)', () => {
    const r = check({ phone: '  9876543210  ', password: 'x' })
    expect(r.success && r.data.phone).toBe('9876543210')
  })

  it('does not trim the password: spaces can be part of it', () => {
    const r = check({ phone: '9876543210', password: '  spaced  ' })
    expect(r.success && r.data.password).toBe('  spaced  ')
  })

  it('asks for both fields when empty', () => {
    const r = check({ phone: '', password: '' })
    expect(r.success).toBe(false)
    const messages = !r.success ? r.error.issues.map((i) => i.message) : []
    expect(messages).toEqual(expect.arrayContaining(['Enter your phone number.', 'Enter your password.']))
  })

  it('rejects a phone that is only spaces', () => {
    expect(check({ phone: '      ', password: 'x' }).success).toBe(false)
  })

  it('matches the backend limits (phone 5 to 20, password up to 200)', () => {
    expect(check({ phone: '1234', password: 'x' }).success).toBe(false)
    expect(check({ phone: '1'.repeat(21), password: 'x' }).success).toBe(false)
    expect(check({ phone: '12345', password: 'x'.repeat(200) }).success).toBe(true)
    expect(check({ phone: '12345', password: 'x'.repeat(201) }).success).toBe(false)
  })

  it('does not reveal a minimum password length to someone who is only guessing', () => {
    expect(check({ phone: '9876543210', password: 'a' }).success).toBe(true)
  })
})
