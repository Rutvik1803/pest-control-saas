import { describe, expect, it } from 'vitest'

import { METHODS, paidWords } from './payment'

describe('payment words', () => {
  it('offers cash, UPI and another way, in that order', () => {
    expect(METHODS.map((m) => m.value)).toEqual(['cash', 'upi', 'other'])
    expect(METHODS.map((m) => m.button)).toEqual(['Paid in cash', 'Paid by UPI', 'Paid another way'])
  })
  it('says how it was paid in a few words', () => {
    expect(paidWords('cash')).toBe('in cash')
    expect(paidWords('upi')).toBe('by UPI')
    expect(paidWords('other')).toBe('another way')
  })
  it('never says "undefined" or "null" for a missing method', () => {
    expect(paidWords(null)).toBe('another way')
    expect(paidWords(undefined)).toBe('another way')
  })
})
