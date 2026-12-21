/**
 * Money arrives from the server as exact text ("123456.50"). It is formatted here by moving digits around, never by
 * turning it into a floating-point number, so what is shown is exactly what is stored.
 */
export function formatRupees(amount: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount.trim())
  if (!match) return '—' // never show a made-up number
  const [, minus = '', whole = '0', fraction = ''] = match
  const digits = whole.replace(/^0+(?=\d)/, '')
  // Indian grouping: the last three digits, then pairs (12,34,567).
  const head = digits.slice(0, -3)
  const tail = digits.slice(-3)
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${tail}` : tail
  return `${minus}₹${grouped}.${fraction.padEnd(2, '0')}`
}

/** "2026-12-21" -> "Monday, 21 December 2026", without any time-zone shift (it is a calendar date, not a moment). */
export function formatLongDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== d) return isoDate
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
}

/** `count(1, 'job')` is "1 job"; `count(3, 'job')` is "3 jobs". */
export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`
}
