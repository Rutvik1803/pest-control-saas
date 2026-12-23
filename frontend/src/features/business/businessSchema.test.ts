import { describe, expect, it } from 'vitest'

import { businessSchema, MAX_ADDRESS, MAX_NAME, MAX_TERMS, MAX_UPI, type BusinessFormInput } from './businessSchema'

const ok: BusinessFormInput = { name: 'Shah Pest Control', phone: '98765 43210', address: '12 Shyamal Society, Satellite', upiId: 'shahpest@okaxis', warrantyTerms: 'Covers the treated area only.' }
const problems = (over: Partial<BusinessFormInput>) => {
  const result = businessSchema.safeParse({ ...ok, ...over })
  return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]))
}

describe('the business details form', () => {
  it('accepts full details and cleans the phone and the name', () => {
    const v = businessSchema.parse({ ...ok, name: '  Shah Pest Control  ', phone: '+91 98765-43210', upiId: '  shahpest@okaxis ' })
    expect(v.name).toBe('Shah Pest Control')
    expect(v.phone).toBe('+919876543210')
    expect(v.upiId).toBe('shahpest@okaxis')
  })
  it('accepts every optional detail left empty', () => {
    expect(problems({ phone: '', address: '', upiId: '', warrantyTerms: '' })).toEqual({})
  })
  it('needs a name, at most 100 characters, with no control characters', () => {
    expect(problems({ name: '   ' })['name']).toBe('Enter the business name.')
    expect(problems({ name: 'x'.repeat(MAX_NAME + 1) })['name']).toBe('Use at most 100 characters.')
    expect(problems({ name: 'x'.repeat(MAX_NAME) })['name']).toBeUndefined()
    expect(problems({ name: 'a\u0000b' })['name']).toMatch(/cannot be saved/)
  })
  it('a phone is 5 to 15 digits with an optional +, or empty', () => {
    expect(problems({ phone: '1234' })['phone']).toMatch(/5 to 15 digits/)
    expect(problems({ phone: '1'.repeat(16) })['phone']).toMatch(/5 to 15 digits/)
    expect(problems({ phone: 'call me' })['phone']).toMatch(/5 to 15 digits/)
    expect(problems({ phone: '12345' })['phone']).toBeUndefined()
    expect(problems({ phone: '   ' })['phone']).toBeUndefined() // only spaces is the same as empty
  })
  it('an address is at most 300 characters and may have several lines', () => {
    expect(problems({ address: 'a'.repeat(MAX_ADDRESS) })['address']).toBeUndefined()
    expect(problems({ address: 'a'.repeat(MAX_ADDRESS + 1) })['address']).toBe('Use at most 300 characters.')
    expect(problems({ address: '12 Shyamal Society\nSatellite\nAhmedabad' })['address']).toBeUndefined()
    expect(problems({ address: 'a\u0000b' })['address']).toMatch(/cannot be saved/)
  })
  it('a UPI id looks like name@bank', () => {
    for (const good of ['shahpest@okaxis', 'a.b-c_d@ybl', 'ab@cd', '9876543210@paytm']) expect(problems({ upiId: good })['upiId'], good).toBeUndefined()
    for (const bad of ['shahpest', '@okaxis', 'a@b', 'shah pest@okaxis', 'shahpest@ok axis', 'shahpest@', 'a@b@c', 'shahpest@ok-axis', 'x'.repeat(65) + '@okaxis', 'x@' + 'y'.repeat(65)]) {
      expect(problems({ upiId: bad })['upiId'], bad).toBe('A UPI id looks like name@bank.')
    }
    expect(problems({ upiId: 'x'.repeat(MAX_UPI + 1) })['upiId']).toBe('Use at most 100 characters.')
  })
  it('the warranty terms are at most 1000 characters', () => {
    expect(problems({ warrantyTerms: 'w'.repeat(MAX_TERMS) })['warrantyTerms']).toBeUndefined()
    expect(problems({ warrantyTerms: 'w'.repeat(MAX_TERMS + 1) })['warrantyTerms']).toBe('Use at most 1000 characters.')
  })
})
