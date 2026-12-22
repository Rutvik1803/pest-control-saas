/**
 * The link that opens WhatsApp with a message typed (the server builds it: a "click to chat" link with the customer's number and the
 * message, fully encoded). Before the app puts any link into the page it checks it is exactly that and nothing else: https, the
 * WhatsApp host, a number of 8 to 15 digits as the path, and only a `text` parameter. Anything else (another site, a script link, a
 * second parameter, a login in the address, a port) is refused, so a bad answer can never send someone away from WhatsApp.
 */
const HOST = 'wa.me'

export function safeWhatsAppLink(link: string | null | undefined): string | null {
  if (!link || link.length > 4000) return null
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== HOST || url.port !== '' || url.username !== '' || url.password !== '' || url.hash !== '') return null
  if (!/^\/\d{8,15}$/.test(url.pathname)) return null
  const keys = [...url.searchParams.keys()]
  if (keys.length > 1 || (keys.length === 1 && keys[0] !== 'text')) return null
  return url.href
}
