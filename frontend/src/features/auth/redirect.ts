import type { Role } from './api'

/** Where each kind of user lands after signing in. (This is convenience only: the server enforces who may do what.) */
export function roleHome(role: Role): string {
  return role === 'technician' ? '/today' : '/'
}

function toPath(from: unknown): string | null {
  if (typeof from === 'string') return from
  if (typeof from === 'object' && from !== null && 'pathname' in from && typeof from.pathname === 'string') {
    const search = 'search' in from && typeof from.search === 'string' ? from.search : ''
    const hash = 'hash' in from && typeof from.hash === 'string' ? from.hash : ''
    return from.pathname + search + hash
  }
  return null
}

const DUMMY = 'http://app.invalid'

/**
 * After signing in, return to the page the person was trying to reach, but ONLY if it is a page inside this app.
 * Anything that could send someone to another site (a full address, "//evil.example", a backslash trick, control
 * characters) is ignored and the fallback is used. This closes the classic "open redirect" phishing hole.
 */
export function safeRedirect(from: unknown, fallback: string): string {
  const path = toPath(from)
  if (!path || path.length > 2000) return fallback
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) return fallback
  let url: URL
  try {
    url = new URL(path, DUMMY)
  } catch {
    return fallback
  }
  if (url.origin !== DUMMY || url.pathname === '/login') return fallback
  return path
}
