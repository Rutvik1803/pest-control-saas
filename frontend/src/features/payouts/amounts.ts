import { fromHundredths, toHundredths } from '@/lib/decimal'

/**
 * The exact sum of amounts the server sent, written as the server writes them ("1500.00"). Whole paise, never a floating-point
 * number. It is only shown to the person and sent back as a safety check: the server adds the same jobs itself and refuses the
 * payment if the two totals differ, so the screen is never the source of the money.
 */
export function sumAmounts(amounts: string[]): string {
  let total = 0n
  for (const amount of amounts) total += toHundredths(amount) ?? 0n
  return fromHundredths(total)
}

/** True for an amount the server will take as a technician's pay: up to 7 digits and 2 decimals, not negative. */
export function isPay(text: string): boolean {
  const value = toHundredths(text)
  return value !== null && value <= 100_000_000n // ₹10,00,000 a job, the server's own limit
}
