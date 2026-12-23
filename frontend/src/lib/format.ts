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

/** "2028-03-12" -> "12 Mar 2028", on the right day for anyone (a calendar date, not a moment). */
export function formatShortDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== d) return isoDate
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

/** How long a warranty has left, in plain words: "ends today", "1 day left", "ended 3 days ago". */
export function warrantyTimeLeft(daysLeft: number): string {
  if (daysLeft === 0) return 'ends today'
  if (daysLeft === 1) return '1 day left'
  if (daysLeft > 1) return `${daysLeft} days left`
  const ago = -daysLeft
  return ago === 1 ? 'ended 1 day ago' : `ended ${ago} days ago`
}

/** "2026-12-22" -> "Tue, 22 Dec": short, with the weekday, for lists. A calendar date, so no time-zone shift. */
export function formatWeekdayDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== d) return isoDate
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date)
}

/**
 * The calendar date of a moment (a timestamp such as "2026-12-21T10:00:00Z") as the viewer's own device sees it, for
 * showing "paid on 21 Dec 2026". It is only for showing: nothing is decided from it (what counts as "today" comes from
 * the server). Near midnight, a device in a different time zone from the business may show the neighbouring day.
 */
export function formatMomentDate(moment: string): string {
  const parsed = new Date(moment)
  if (Number.isNaN(parsed.getTime())) return moment
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * A moment with its time, as the viewer's own device shows it: "22 Dec 2026, 3:45 pm". For the activity log, where the time of
 * day matters. Only for showing: nothing is decided from it.
 */
export function formatDateTime(moment: string): string {
  const parsed = new Date(moment)
  if (Number.isNaN(parsed.getTime())) return moment
  const date = parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  const time = parsed.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
  return `${date}, ${time}`
}
