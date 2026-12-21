/** The longest note the server accepts. */
export const NOTE_MAX = 2000

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** What is wrong with a note, in a sentence, or undefined. (The server checks too; this saves a round trip.) */
export function noteProblem(text: string): string | undefined {
  if (text.length > NOTE_MAX) return `Use at most ${NOTE_MAX} characters.`
  if (CONTROL.test(text)) return 'That contains a character that cannot be saved.'
  return undefined
}
