import { describe, expect, it } from 'vitest'

import { crossFieldProblems, memberSchema, PAY_PROBLEM, type MemberFormInput } from './memberSchema'

const ok: MemberFormInput = { name: 'Imran Khan', phone: '98765 43210', role: 'technician', jobPay: '500', password: 'kfmq-7xtn-hpwa' }
const problems = (over: Partial<MemberFormInput>) => {
  const result = memberSchema.safeParse({ ...ok, ...over })
  return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]))
}

describe('the add-a-person form', () => {
  it('accepts a technician and cleans the phone number and the name', () => {
    const result = memberSchema.parse({ ...ok, name: '  Imran Khan  ', phone: '+91 98765-43210' })
    expect(result.name).toBe('Imran Khan')
    expect(result.phone).toBe('+919876543210')
  })
  it('needs a name, at most 100 characters, with no control characters', () => {
    expect(problems({ name: '   ' })['name']).toBe('Enter their name.')
    expect(problems({ name: 'x'.repeat(101) })['name']).toBe('Use at most 100 characters.')
    expect(problems({ name: 'x'.repeat(100) })['name']).toBeUndefined()
    expect(problems({ name: 'a\u0000b' })['name']).toMatch(/cannot be saved/)
  })
  it('needs a phone of 5 to 15 digits', () => {
    expect(problems({ phone: '1234' })['phone']).toMatch(/5 to 15 digits/)
    expect(problems({ phone: '1'.repeat(16) })['phone']).toMatch(/5 to 15 digits/)
    expect(problems({ phone: 'abc' })['phone']).toMatch(/5 to 15 digits/)
    expect(problems({ phone: '12345' })['phone']).toBeUndefined()
  })
  it('needs a role: staff or technician, never owner', () => {
    expect(problems({ role: '' as never })['role']).toBe('Choose what they do.')
    expect(problems({ role: 'owner' as never })['role']).toBe('Choose what they do.')
    expect(problems({ role: 'staff' })['role']).toBeUndefined()
  })
  it('a technician needs a valid pay: exact rupees, up to 10,00,000, at most 2 decimals', () => {
    for (const good of ['0', '500', '500.5', '500.50', '1000000', '.5']) expect(problems({ jobPay: good })['jobPay'], good).toBeUndefined()
    for (const bad of ['', ' ', 'abc', '-1', '1,000', '500.555', '1000000.01', '1e3', '5 0']) expect(problems({ jobPay: bad })['jobPay'], bad).toBe(PAY_PROBLEM)
  })
  it('staff do not need a pay, whatever is in that box', () => {
    expect(problems({ role: 'staff', jobPay: '' })['jobPay']).toBeUndefined()
    expect(problems({ role: 'staff', jobPay: 'rubbish' })['jobPay']).toBeUndefined()
  })
  it('checks the password the same way the server will, in words', () => {
    expect(problems({ password: 'short' })['password']).toBe('Use at least 10 characters.')
    expect(problems({ password: 'aaaaaaaaaaaa' })['password']).toMatch(/too simple/)
    expect(problems({ password: 'x9876543210y', phone: '9876543210' })['password']).toMatch(/phone number/)
    expect(problems({ password: 'kfmq-7xtn-hpwa' })['password']).toBeUndefined()
  })
  it('checks the password against the phone as typed with spaces and dashes', () => {
    expect(problems({ password: 'x9876543210y', phone: '98765-43210' })['password']).toMatch(/phone number/)
  })
})

describe('problems shown together', () => {
  it('the pay and the password are reported even while the name is still empty', () => {
    const result = memberSchema.safeParse({ ...ok, name: '', jobPay: '', password: 'short' })
    const paths = result.success ? [] : result.error.issues.map((i) => String(i.path[0]))
    expect(paths).toContain('name')
    // The schema skips whole-form checks while a single field is wrong; crossFieldProblems is what the form adds on top.
    expect(crossFieldProblems({ ...ok, jobPay: '', password: 'short' })).toEqual({ jobPay: PAY_PROBLEM, password: 'Use at least 10 characters.' })
  })
  it('reports nothing when the pay is not needed and the password is fine', () => {
    expect(crossFieldProblems({ ...ok, role: 'staff', jobPay: '' })).toEqual({})
  })
})
