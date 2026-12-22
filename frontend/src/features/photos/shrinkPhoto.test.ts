import { describe, expect, it } from 'vitest'

import { MAX_SIDE, shrinkPhoto, targetSize } from './shrinkPhoto'

describe('targetSize', () => {
  it('leaves a photo that is already small enough alone', () => {
    expect(targetSize(1600, 1200)).toEqual({ width: 1600, height: 1200, scaled: false })
    expect(targetSize(MAX_SIDE, 1000)).toEqual({ width: MAX_SIDE, height: 1000, scaled: false })
  })
  it('brings a big landscape photo down to 2000 on its longest side, keeping its shape', () => {
    expect(targetSize(4000, 3000)).toEqual({ width: 2000, height: 1500, scaled: true })
  })
  it('does the same for a tall (portrait) photo', () => {
    expect(targetSize(3000, 4000)).toEqual({ width: 1500, height: 2000, scaled: true })
  })
  it('never makes a side zero, even for a very thin photo', () => {
    const size = targetSize(20000, 3)
    expect(size.width).toBe(2000)
    expect(size.height).toBeGreaterThanOrEqual(1)
  })
})

describe('shrinkPhoto when the browser cannot do it', () => {
  it('sends the original file unchanged (the server decides), never failing', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' })
    expect(await shrinkPhoto(file)).toBe(file) // jsdom has no image decoding: the safe fallback is exercised for real
  })
})
