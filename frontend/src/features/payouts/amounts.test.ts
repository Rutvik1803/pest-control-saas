import { describe, expect, it } from 'vitest'

import { isPay, sumAmounts } from './amounts'

describe('sumAmounts', () => {
  it('adds amounts exactly, to the paisa', () => {
    expect(sumAmounts(['0.10', '0.20'])).toBe('0.30') // floating point would say 0.30000000000000004
    expect(sumAmounts(['150.00', '150.00', '75.50'])).toBe('375.50')
  })
  it('adds large amounts exactly', () => {
    expect(sumAmounts(['999999.99', '0.01'])).toBe('1000000.00')
    expect(sumAmounts(['12345678.90', '87654321.10'])).toBe('100000000.00')
  })
  it('says 0.00 for nothing', () => {
    expect(sumAmounts([])).toBe('0.00')
  })
  it('treats an amount that is not a number as nothing rather than breaking', () => {
    expect(sumAmounts(['100.00', 'nope', ''])).toBe('100.00')
  })
  it('accepts amounts written with fewer decimals', () => {
    expect(sumAmounts(['100', '0.5'])).toBe('100.50')
  })
})

describe('isPay', () => {
  it.each(['0', '0.00', '150', '150.5', '150.50', '1000000', '1000000.00'])('accepts %s', (text) => {
    expect(isPay(text)).toBe(true)
  })
  it.each(['', '.', '-5', '1e3', '1,500', '150.555', ' ', 'abc', '1000000.01', '99999999999'])('refuses %j', (text) => {
    expect(isPay(text)).toBe(false)
  })
})
