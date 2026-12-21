import { describe, expect, it } from 'vitest'

import { cleanPhone, telHref } from './phone'

describe('phone numbers', () => {
  it('removes spaces and dashes, like the server', () => {
    expect(cleanPhone(' 98765 43210 ')).toBe('9876543210')
    expect(cleanPhone('98765-43210')).toBe('9876543210')
    expect(cleanPhone('+91 98765-43210')).toBe('+919876543210')
  })
  it('makes a call link only from plain digits (with an optional +)', () => {
    expect(telHref('9876543210')).toBe('tel:9876543210')
    expect(telHref('+919876543210')).toBe('tel:+919876543210')
  })
  it.each(['javascript:alert(1)', 'tel:123;evil', '98765 43210', '1234', '1'.repeat(16), '', '9876543210"', '<9876543210>', '+', '++919876543210'])(
    'never makes a link from %j',
    (bad) => {
      expect(telHref(bad)).toBeNull()
    },
  )
})
