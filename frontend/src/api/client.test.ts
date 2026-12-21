import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError, BASE_URL, createApiClient, fetchWithLimit, fetchWithTimeout, setSessionLostHandler, TIMEOUT_MS, UPLOAD_TIMEOUT_MS, unwrap } from './client'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

/** A client wired to a fake network. Requests are recorded so tests can look at exactly what was sent. */
function fakeNetwork(reply: () => Response | Promise<Response>) {
  const sent: Request[] = []
  const api = createApiClient({
    baseUrl: 'http://localhost/api',
    fetch: async (request) => {
      sent.push(request)
      return reply()
    },
  })
  return { api, sent }
}

afterEach(() => {
  setSessionLostHandler(undefined)
})

describe('the API client', () => {
  it('only ever uses a relative address on this site, never an absolute one', () => {
    expect(BASE_URL).toBe('/api')
    expect(BASE_URL.startsWith('/')).toBe(true)
    expect(BASE_URL.startsWith('//')).toBe(false)
  })

  it('returns the data of a good answer', async () => {
    const { api } = fakeNetwork(() => json({ status: 'ok' }))
    await expect(unwrap(api.GET('/health'))).resolves.toEqual({ status: 'ok' })
  })

  it('sends cookies only to our own site', async () => {
    const { api, sent } = fakeNetwork(() => json({ status: 'ok' }))
    await unwrap(api.GET('/health'))
    expect(sent[0]?.credentials).toBe('same-origin')
  })

  it('turns an error answer into an ApiError with a safe message', async () => {
    const { api } = fakeNetwork(() => json({ detail: 'secret stack trace' }, 500))
    const error = await unwrap(api.GET('/health')).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(500)
    expect((error as ApiError).message).not.toMatch(/secret/)
  })

  it('reads Retry-After from a 429', async () => {
    const { api } = fakeNetwork(() => json({ detail: 'x' }, 429, { 'retry-after': '12' }))
    const error = (await unwrap(api.GET('/health')).catch((e: unknown) => e)) as ApiError
    expect(error.retryAfterSeconds).toBe(12)
  })

  it('turns a dead network into an ApiError with status 0', async () => {
    const api = createApiClient({
      baseUrl: 'http://localhost/api',
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
    })
    const error = (await unwrap(api.GET('/health')).catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(0)
  })
})

describe('losing the session', () => {
  it('tells the session layer when a normal call gets a 401', async () => {
    const lost = vi.fn()
    setSessionLostHandler(lost)
    const { api } = fakeNetwork(() => json({ detail: 'Not authenticated.' }, 401))
    await unwrap(api.GET('/customers', { params: { query: {} } })).catch(() => undefined)
    expect(lost).toHaveBeenCalledTimes(1)
  })

  it('does NOT treat a wrong password on login as a lost session', async () => {
    const lost = vi.fn()
    setSessionLostHandler(lost)
    const { api } = fakeNetwork(() => json({ detail: 'Invalid phone or password.' }, 401))
    await unwrap(api.POST('/auth/login', { body: { phone: '9876543210', password: 'x' } })).catch(() => undefined)
    expect(lost).not.toHaveBeenCalled()
  })

  it('does NOT treat "not signed in yet" on the who-am-I call as a lost session', async () => {
    const lost = vi.fn()
    setSessionLostHandler(lost)
    const { api } = fakeNetwork(() => json({ detail: 'Not authenticated.' }, 401))
    await unwrap(api.GET('/auth/me')).catch(() => undefined)
    expect(lost).not.toHaveBeenCalled()
  })
})

describe('the timeout wrapper', () => {
  it('gives every request a time limit, and still honours the caller cancelling', async () => {
    let seen: Request | undefined
    vi.stubGlobal('fetch', (request: Request) => {
      seen = request
      return Promise.resolve(new Response('{}'))
    })
    const caller = new AbortController()
    await fetchWithTimeout(new Request('http://localhost/api/health', { signal: caller.signal }))
    expect(seen?.signal).toBeInstanceOf(AbortSignal)
    expect(seen?.signal.aborted).toBe(false)
    caller.abort()
    expect(seen?.signal.aborted).toBe(true)
    vi.unstubAllGlobals()
  })

  it('gives a photo upload longer than an ordinary request (a phone connection may be slow)', () => {
    expect(UPLOAD_TIMEOUT_MS).toBeGreaterThan(TIMEOUT_MS)
  })
  it('really stops a request that takes longer than its limit', async () => {
    let seen: Request | undefined
    vi.stubGlobal('fetch', (request: Request) => {
      seen = request
      return new Promise(() => {})
    })
    void fetchWithLimit(20)(new Request('http://localhost/api/health'))
    expect(seen?.signal.aborted).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(seen?.signal.aborted).toBe(true)
    vi.unstubAllGlobals()
  })
})
