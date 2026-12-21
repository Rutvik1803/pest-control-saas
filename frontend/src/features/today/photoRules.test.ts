import { describe, expect, it } from 'vitest'

import { fitPhotos, MAX_PHOTOS_PER_JOB, photoProblem } from './photoRules'

describe('photoProblem', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', (type) => {
    expect(photoProblem({ type, size: 1000 })).toBeNull()
  })
  it.each(['image/gif', 'image/heic', 'application/pdf', 'text/html', ''])('refuses %j in words', (type) => {
    expect(photoProblem({ type, size: 1000 })).toBe('Only JPEG, PNG or WebP photos can be added.')
  })
  it('refuses an empty file', () => {
    expect(photoProblem({ type: 'image/jpeg', size: 0 })).toBe('That photo is empty.')
  })
})

describe('fitPhotos', () => {
  const some = (n: number) => Array.from({ length: n }, (_, i) => i)
  it('takes all of them when there is room', () => {
    expect(fitPhotos(some(3), 2)).toEqual({ fits: [0, 1, 2], left: 0 })
  })
  it('takes only what fits and says how many were left out', () => {
    expect(fitPhotos(some(5), MAX_PHOTOS_PER_JOB - 2)).toEqual({ fits: [0, 1], left: 3 })
  })
  it('takes none when the job is full', () => {
    expect(fitPhotos(some(2), MAX_PHOTOS_PER_JOB)).toEqual({ fits: [], left: 2 })
  })
  it('counts photos still being sent as taking room', () => {
    expect(fitPhotos(some(4), 8, 3)).toEqual({ fits: [0], left: 3 })
  })
  it('never goes negative even when already over', () => {
    expect(fitPhotos(some(1), 50)).toEqual({ fits: [], left: 1 })
  })
})
