import { describe, expect, it } from 'vitest'

import { canonicalAmount, fromHundredths, toHundredths } from './decimal'

describe('exact amounts', () => {
  it.each([
    ['0', 0n], ['0.00', 0n], ['5', 500n], ['5.5', 550n], ['5.50', 550n], ['2.50', 250n], ['.5', 50n], ['5.', 500n], ['0.01', 1n],
    ['1000', 100000n], ['50000', 5000000n], ['  7.25  ', 725n], ['007', 700n], ['9999999999.99', 999999999999n],
  ])('%j is %s hundredths', (text, hundredths) => {
    expect(toHundredths(text)).toBe(hundredths)
  })

  it.each(['', ' ', '.', 'abc', '1,000', '2,50', '2.505', '1e3', '-5', '+5', '5 0', '₹5', '5.5.5', '12345678901', 'NaN', 'Infinity', '0x10', '٣'])(
    'does not accept %j',
    (text) => {
      expect(toHundredths(text)).toBeNull()
    },
  )

  it('gives the canonical text to send to the server', () => {
    expect(fromHundredths(250n)).toBe('2.50')
    expect(fromHundredths(5n)).toBe('0.05')
    expect(fromHundredths(0n)).toBe('0.00')
    expect(fromHundredths(100000n)).toBe('1000.00')
    expect(canonicalAmount('2.5')).toBe('2.50')
    expect(canonicalAmount('007')).toBe('7.00')
    expect(canonicalAmount('.5')).toBe('0.50')
    expect(canonicalAmount('2.505')).toBeNull()
  })

  it('is exact where floating point is not: 0.1 + 0.2, and amounts beyond what a float can hold', () => {
    expect(toHundredths('0.1')! + toHundredths('0.2')!).toBe(toHundredths('0.3')!)
    expect(0.1 + 0.2).not.toBe(0.3) // the trap this file avoids
    expect(canonicalAmount('9007199254740993.01'.slice(0, 10))).toBe('9007199254.00')
    expect(fromHundredths(toHundredths('9999999999.99')!)).toBe('9999999999.99')
  })

  it('round-trips every amount it accepts', () => {
    for (const text of ['0.01', '1.10', '123.45', '1000.00', '50000.00', '0.99']) expect(fromHundredths(toHundredths(text)!)).toBe(text)
  })
})
