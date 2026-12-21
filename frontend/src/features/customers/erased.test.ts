import { describe, expect, it } from 'vitest'

import { isErased } from './erased'

describe('an erased customer', () => {
  it('is recognised by the server\'s placeholder name and an empty phone', () => {
    expect(isErased({ name: 'Erased customer #12', phone: '' })).toBe(true)
  })
  it('is not guessed from the name alone (a real person could be called that)', () => {
    expect(isErased({ name: 'Erased customer #12', phone: '9876543210' })).toBe(false)
  })
  it('is not guessed from an empty phone alone', () => {
    expect(isErased({ name: 'Mehul Shah', phone: '' })).toBe(false)
  })
  it.each(['Erased customer #', 'Erased customer #12 extra', 'erased customer #12', 'Erased customer 12'])('is not fooled by %j', (name) => {
    expect(isErased({ name, phone: '' })).toBe(false)
  })
})
