import createClient, { type Middleware } from 'openapi-fetch'

import { ApiError, errorFromException, errorFromResponse } from './errors'
import type { paths } from './schema'

/** Every call goes to /api on this app's own address (see vite.config.ts). Never an absolute URL. */
export const BASE_URL = '/api'
export const TIMEOUT_MS = 20_000
/** A photo goes over a phone connection that may be slow, so an upload gets longer than an ordinary request. */
export const UPLOAD_TIMEOUT_MS = 60_000

/** The session lives in an HttpOnly cookie the browser sends by itself. This code never sees or stores it. */
export function fetchWithLimit(limitMs: number): (request: Request) => Promise<Response> {
  return (request) => {
    const timeout = AbortSignal.timeout(limitMs)
    const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([request.signal, timeout]) : timeout
    return fetch(new Request(request, { signal }))
  }
}
export const fetchWithTimeout = fetchWithLimit(TIMEOUT_MS)

/** A wrong password or "not signed in yet" is an expected answer on these two, not a lost session. */
const EXPECTED_401 = new Set(['/auth/login', '/auth/me'])
let onSessionLost: (() => void) | undefined

/** The session layer (step 6) registers what happens when the server says the session is gone. */
export function setSessionLostHandler(handler: (() => void) | undefined): void {
  onSessionLost = handler
}

const sessionWatcher: Middleware = {
  onResponse({ response, schemaPath }) {
    if (response.status === 401 && !EXPECTED_401.has(schemaPath)) onSessionLost?.()
  },
}

/** The app uses `client`. Tests build their own with a fake address and a fake network. */
export function createApiClient(options: { baseUrl?: string; fetch?: (request: Request) => Promise<Response> } = {}) {
  const created = createClient<paths>({
    baseUrl: options.baseUrl ?? BASE_URL,
    credentials: 'same-origin',
    fetch: options.fetch ?? fetchWithTimeout,
  })
  created.use(sessionWatcher)
  return created
}

export const client = createApiClient()
/** The same client with the longer limit, used only for sending photos. */
export const uploadClient = createApiClient({ fetch: fetchWithLimit(UPLOAD_TIMEOUT_MS) })

type Settled<T> = { data?: T; error?: unknown; response: Response }

/**
 * Waits for a call and either returns its data or throws one ApiError with a message that is safe to show.
 * Usage: `const customers = await unwrap(client.GET('/customers'))`
 */
export async function unwrap<T>(call: Promise<Settled<T>>): Promise<T> {
  let settled: Settled<T>
  try {
    settled = await call
  } catch (error) {
    throw errorFromException(error)
  }
  if (!settled.response.ok) {
    throw errorFromResponse(settled.response.status, settled.error, settled.response.headers.get('retry-after'))
  }
  return settled.data as T
}

export { ApiError }
