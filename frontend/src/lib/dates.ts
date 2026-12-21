/** Calendar dates as "YYYY-MM-DD" text, worked on without time zones: a date is a day, not a moment. */

export function isRealDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return false
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

/** "2026-12-31" + 1 -> "2027-01-01". Returns null if the input is not a real date. */
export function addDays(iso: string, days: number): string | null {
  if (!isRealDate(iso)) return null
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
