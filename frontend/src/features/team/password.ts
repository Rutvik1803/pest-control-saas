/**
 * Passwords the owner sets for other people. The server has the final say (it also refuses common passwords); these checks
 * only say the obvious things at once, in plain words, before anything is sent.
 */
export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 200

/** Why this password will not do, in words, or null if it looks fine. `phone` is the person's sign-in number. */
export function passwordProblem(password: string, phone: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (password.length > MAX_PASSWORD_LENGTH) return 'That password is too long.'
  if (new Set(password).size < 4) return 'That password is too simple. Mix more different characters.'
  const phoneDigits = phone.replace(/\D/g, '')
  const passwordDigits = password.replace(/\D/g, '')
  if (phoneDigits.length >= 7 && passwordDigits.includes(phoneDigits)) return 'The password must not contain their phone number.'
  return null
}

// Letters and digits that cannot be mistaken for each other when read out loud or written down: no 0/o, 1/l/i.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const GROUPS = 3
const GROUP_LENGTH = 4

/**
 * A password the owner can read out: three groups of four, like "kfmq-7xtn-hpwa". Chosen with the browser's secure random
 * numbers (never Math.random), without modulo bias. About 59 bits, far above what the server asks for.
 */
export function suggestPassword(fill: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const limit = 256 - (256 % ALPHABET.length) // bytes at or above this would favour the first letters, so they are thrown away
  const letters: string[] = []
  while (letters.length < GROUPS * GROUP_LENGTH) {
    for (const byte of fill(new Uint8Array(32))) {
      if (byte < limit && letters.length < GROUPS * GROUP_LENGTH) letters.push(ALPHABET[byte % ALPHABET.length] as string)
    }
  }
  const groups: string[] = []
  for (let i = 0; i < GROUPS; i++) groups.push(letters.slice(i * GROUP_LENGTH, (i + 1) * GROUP_LENGTH).join(''))
  return groups.join('-')
}
