/** The same cleaning the server applies: spaces and dashes are removed. */
export function cleanPhone(raw: string): string {
  return raw.trim().replace(/[ -]/g, '')
}

/**
 * A link that starts a phone call, or null if the number is not plain digits (with an optional leading +).
 * Only that shape is ever put into a link, so odd data can never become a `javascript:` or other kind of address.
 */
export function telHref(phone: string): string | null {
  return /^\+?[0-9]{5,15}$/.test(phone) ? `tel:${phone}` : null
}
