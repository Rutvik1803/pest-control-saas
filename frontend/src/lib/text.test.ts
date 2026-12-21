import { describe, expect, it } from 'vitest'

import { NOTE_MAX, noteProblem } from './text'

describe('noteProblem', () => {
  it('accepts ordinary text, line breaks, tabs, Gujarati and emoji', () => {
    expect(noteProblem('Treated the kitchen.\nGate code 1234\tOK')).toBeUndefined()
    expect(noteProblem('ગુજરાતી નોંધ 🙂')).toBeUndefined()
    expect(noteProblem('')).toBeUndefined()
  })
  it('accepts exactly the limit and refuses one more', () => {
    expect(noteProblem('x'.repeat(NOTE_MAX))).toBeUndefined()
    expect(noteProblem('x'.repeat(NOTE_MAX + 1))).toBe('Use at most 2000 characters.')
  })
  it.each(['\u0000', '\u0007', '\u001b', '\u007f'])('refuses the hidden control character %j', (character) => {
    expect(noteProblem(`bad${character}text`)).toBe('That contains a character that cannot be saved.')
  })
})
