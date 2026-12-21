/**
 * Exact amounts for forms. A rate or an area is typed as text and handled as a whole number of hundredths
 * (paise, or hundredths of a square foot), never as a floating-point number, so "2.50" can never become 2.4999999.
 * Prices themselves are never calculated here: the server does that (one source of price maths). This file only
 * decides whether what a person typed is a valid amount.
 */

/** "12", "12.5", "12.50", ".5" and "5." are accepted; signs, commas, exponents, spaces inside and a third decimal are not. */
export function toHundredths(text: string): bigint | null {
  const match = /^(\d{0,10})(?:\.(\d{0,2}))?$/.exec(text.trim())
  if (!match) return null
  const [, whole = '', fraction = ''] = match
  if (whole === '' && fraction === '') return null // "" and "." are not numbers
  return BigInt(whole || '0') * 100n + BigInt(fraction.padEnd(2, '0') || '0')
}

/** 250n -> "2.50". The canonical way to send an amount to the server. */
export function fromHundredths(value: bigint): string {
  const whole = value / 100n
  const fraction = (value % 100n).toString().padStart(2, '0')
  return `${whole}.${fraction}`
}

/** "2.5" -> "2.50", or null if it is not a valid amount. */
export function canonicalAmount(text: string): string | null {
  const value = toHundredths(text)
  return value === null ? null : fromHundredths(value)
}
