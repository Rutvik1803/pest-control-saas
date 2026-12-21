import { describe, expect, it } from 'vitest'

import { parseId } from './ids'

describe('ids from the address bar', () => {
  it('accepts plain positive whole numbers', () => {
    expect(parseId('1')).toBe(1)
    expect(parseId('42')).toBe(42)
    expect(parseId('9007199254740')).toBe(9007199254740)
  })
  it.each([undefined, '', ' ', '0', '-1', '+1', '007', '1.5', '1e5', 'abc', '0x10', '%20', '1 ', ' 1', '١', '99999999999999999999'])('rejects %j', (raw) => {
    expect(parseId(raw)).toBeNull()
  })
})
