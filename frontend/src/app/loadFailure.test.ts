import { describe, expect, it } from 'vitest'

import { isLoadFailure } from './loadFailure'

describe('isLoadFailure', () => {
  it('recognises the way each browser says a screen could not be downloaded', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x.test/assets/TeamPage-abc.js', // Chrome
      'error loading dynamically imported module: https://x.test/assets/TeamPage-abc.js', // Firefox
      'Importing a module script failed.', // Safari
    ]) expect(isLoadFailure(new TypeError(message)), message).toBe(true)
  })
  it('recognises a named chunk error', () => {
    const error = new Error('x')
    error.name = 'ChunkLoadError'
    expect(isLoadFailure(error)).toBe(true)
  })
  it('a screen that fails while drawing is not a download failure', () => {
    expect(isLoadFailure(new TypeError("Cannot read properties of undefined (reading 'name')"))).toBe(false)
    expect(isLoadFailure(new Error('boom'))).toBe(false)
  })
  it('something that is not an error is not one either', () => {
    for (const odd of [undefined, null, 'dynamically imported module', 42, { message: 'dynamically imported module' }]) expect(isLoadFailure(odd)).toBe(false)
  })
})
