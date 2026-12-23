import { describe, expect, it } from 'vitest'

import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordProblem, suggestPassword } from './password'

describe('passwordProblem', () => {
  it('accepts a decent password', () => {
    expect(passwordProblem('kfmq-7xtn-hpwa', '9876543210')).toBeNull()
    expect(passwordProblem('a'.repeat(MIN_PASSWORD_LENGTH - 3) + 'b1c', '')).toBeNull()
  })
  it('asks for at least 10 characters, counting exactly', () => {
    expect(passwordProblem('abcdefghi', '')).toBe('Use at least 10 characters.')
    expect(passwordProblem('abcdefghij', '')).toBeNull() // exactly 10
    expect(passwordProblem('', '')).toBe('Use at least 10 characters.')
  })
  it('refuses more than the server accepts', () => {
    expect(passwordProblem('ab12'.repeat(50), '')).toBeNull() // exactly 200
    expect(passwordProblem('ab12'.repeat(50) + 'c', '')).toBe('That password is too long.')
    expect(MAX_PASSWORD_LENGTH).toBe(200)
  })
  it('refuses one made of fewer than 4 different characters', () => {
    expect(passwordProblem('aaaaaaaaaaaa', '')).toMatch(/too simple/)
    expect(passwordProblem('abababababab', '')).toMatch(/too simple/)
    expect(passwordProblem('abcabcabcabc', '')).toMatch(/too simple/) // 3 different
    expect(passwordProblem('abcdabcdabcd', '')).toBeNull() // 4 different
  })
  it('refuses a password that contains their phone number, even with other characters between the digits', () => {
    expect(passwordProblem('x9876543210y', '9876543210')).toMatch(/phone number/)
    expect(passwordProblem('98765-43210-xy', '+91 98765 43210')).toBeNull() // the number is 919876543210; this has 9876543210 only
    expect(passwordProblem('x919876543210y', '+91 98765 43210')).toMatch(/phone number/)
    expect(passwordProblem('x98765y43210z', '9876543210')).toMatch(/phone number/) // digits in order, letters between
  })
  it('does not apply the phone rule to a short phone number', () => {
    expect(passwordProblem('abc123456xyz', '123456')).toBeNull()
  })
})

describe('suggestPassword', () => {
  const sequence = (values: number[]) => () => new Uint8Array(values)
  it('is three groups of four, easy to read out', () => {
    expect(suggestPassword()).toMatch(/^[a-hjkmnpqrstuvwxyz2-9]{4}-[a-hjkmnpqrstuvwxyz2-9]{4}-[a-hjkmnpqrstuvwxyz2-9]{4}$/)
  })
  it('never uses letters or digits that look alike (0 o 1 l i)', () => {
    for (let i = 0; i < 200; i++) expect(suggestPassword()).not.toMatch(/[0o1li]/)
  })
  it('is acceptable to the checks, for any phone number', () => {
    for (let i = 0; i < 200; i++) expect(passwordProblem(suggestPassword(), '9876543210')).toBeNull()
  })
  it('is different every time', () => {
    expect(new Set(Array.from({ length: 50 }, () => suggestPassword())).size).toBe(50)
  })
  it('turns bytes into letters exactly, and throws away the bytes that would favour some letters', () => {
    // 31 letters, so bytes 0 to 247 are used (8 full turns of 31) and 248 to 255 are skipped.
    // Letters by position: 0=a 1=b 2=c 3=d ... 30=9 (the last). So 30 -> 9, 31 -> a, 32 -> b, 247 (= 7 x 31 + 30) -> 9.
    const first = [0, 1, 2, 3, 30, 31, 32, 247, 248, 255, 254, 253, 0, 0, 0, 0] // 12 usable bytes: abcd 9ab9 then the four zeros give aaaa
    const made = suggestPassword(sequence([...first, 1, 1, 1, 1, ...Array(16).fill(255)]))
    expect(made).toBe('abcd-9ab9-aaaa')
  })
  it('asks the random source for bytes, and keeps asking until it has enough letters', () => {
    let calls = 0
    const made = suggestPassword((bytes) => {
      calls++
      return calls === 1 ? new Uint8Array(bytes.length).fill(255) : bytes.map((_, i) => i) // the first call is all thrown away
    })
    expect(calls).toBe(2)
    expect(made).toHaveLength(14)
  })
})
