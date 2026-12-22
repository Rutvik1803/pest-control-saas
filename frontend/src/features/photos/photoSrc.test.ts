import { describe, expect, it } from 'vitest'

import { photoSrc } from './photoSrc'

describe('photoSrc', () => {
  it('points at our own API, by number only', () => {
    expect(photoSrc(7)).toBe('/api/photos/7')
  })
  it('cannot be turned into a different address by a strange number', () => {
    expect(photoSrc(7.9)).toBe('/api/photos/7')
    expect(photoSrc(Number.NaN)).toBe('/api/photos/NaN') // never a path with slashes or a host, whatever arrives
    expect(photoSrc(7)).not.toMatch(/^[a-z]+:|\/\//)
  })
})
