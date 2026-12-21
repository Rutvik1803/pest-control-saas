/** An id from the address bar: a plain positive whole number, or null. Anything else never reaches the server. */
export function parseId(raw: string | undefined): number | null {
  return raw !== undefined && /^[1-9][0-9]{0,15}$/.test(raw) ? Number(raw) : null
}
