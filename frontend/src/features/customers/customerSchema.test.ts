import { describe, expect, it } from 'vitest'

import { customerSchema } from './customerSchema'

const good = { name: 'Mehul Shah', phone: '98765 43210', area: '', address: '', notes: '', whatsappOptOut: false }
const run = (over: Record<string, unknown> = {}) => customerSchema.safeParse({ ...good, ...over })
const messages = (over: Record<string, unknown>) => {
  const r = run(over)
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
}

describe('customer form rules', () => {
  it('accepts name and phone alone, cleaning the phone like the server', () => {
    const r = run()
    expect(r.success && r.data.phone).toBe('9876543210')
  })
  it('trims the name', () => {
    const r = run({ name: '  Mehul Shah  ' })
    expect(r.success && r.data.name).toBe('Mehul Shah')
  })
  it('needs a name, and a name of only spaces is not a name', () => {
    expect(messages({ name: '' })).toContain("name: Enter the customer's name.")
    expect(messages({ name: '     ' })).toContain("name: Enter the customer's name.")
  })
  it.each(['1234', '12345678901234567', 'abcdefghij', '98765 4321O', '+', ''])('refuses the phone %j', (phone) => {
    expect(messages({ phone }).join()).toMatch(/phone: Enter a phone number with 5 to 15 digits/)
  })
  it.each(['12345', '+919876543210', '098765-43210', '1'.repeat(15)])('accepts the phone %j', (phone) => {
    expect(messages({ phone })).toEqual([])
  })
  it('has the same length limits as the server (100, 100, 500, 2000)', () => {
    expect(messages({ name: 'x'.repeat(100) })).toEqual([])
    expect(messages({ name: 'x'.repeat(101) }).join()).toMatch(/at most 100/)
    expect(messages({ area: 'x'.repeat(101) }).join()).toMatch(/area: Use at most 100/)
    expect(messages({ address: 'x'.repeat(501) }).join()).toMatch(/address: Use at most 500/)
    expect(messages({ notes: 'x'.repeat(2001) }).join()).toMatch(/notes: Use at most 2000/)
    expect(messages({ address: 'x'.repeat(500), notes: 'x'.repeat(2000) })).toEqual([])
  })
  it('refuses characters the server cannot store (NUL and other control characters), but allows line breaks', () => {
    for (const field of ['name', 'area', 'address', 'notes']) {
      expect(messages({ [field]: 'bad\u0000text' }).join(), field).toMatch(/cannot be saved/)
      expect(messages({ [field]: 'bad\u0007text' }).join(), field).toMatch(/cannot be saved/)
    }
    expect(messages({ address: 'Line one\nLine two\tend' })).toEqual([])
  })
  it('accepts Gujarati, accents and emoji (people have many kinds of names)', () => {
    expect(messages({ name: 'મહેશ પટેલ', area: 'સેટેલાઇટ', address: 'José 🏠' })).toEqual([])
  })
  it('treats text that looks like code as plain text (it is only ever displayed as text)', () => {
    expect(messages({ name: '<img src=x onerror=alert(1)>', notes: "'; DROP TABLE customers; --" })).toEqual([])
  })
})
