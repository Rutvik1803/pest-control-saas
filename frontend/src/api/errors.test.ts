import { describe, expect, it } from 'vitest'

import { ApiError, errorFromException, errorFromResponse } from './errors'

describe('errors from a response', () => {
  it('shows the backend\'s own plain message for a normal 4xx answer', () => {
    const e = errorFromResponse(409, { detail: 'That invoice is already paid.' })
    expect(e).toBeInstanceOf(ApiError)
    expect(e.status).toBe(409)
    expect(e.message).toBe('That invoice is already paid.')
  })

  it.each([500, 502, 503, 504])('never shows server detail for a %i, only a fixed sentence', (status) => {
    const e = errorFromResponse(status, { detail: 'psycopg.OperationalError: password for user app_user at 10.0.0.5' })
    expect(e.message).toBe('Something went wrong on our side. Please try again in a moment.')
    expect(e.message).not.toMatch(/psycopg|password|10\.0/)
  })

  it('maps a rejected form (422) to one message per field, using the field name', () => {
    const e = errorFromResponse(422, {
      detail: [
        { loc: ['body', 'phone'], msg: 'String should have at least 5 characters', type: 'string_too_short' },
        { loc: ['body', 'name'], msg: 'Field required', type: 'missing' },
        { loc: ['body', 'phone'], msg: 'a second message for the same field', type: 'x' },
      ],
    })
    expect(e.fieldErrors).toEqual({ phone: 'String should have at least 5 characters', name: 'Field required' })
    expect(e.message).toBe('Please check the highlighted fields.')
  })

  it('ignores malformed 422 entries instead of crashing', () => {
    const e = errorFromResponse(422, { detail: [null, 5, { msg: 7 }, { loc: 'x' }] })
    expect(e.fieldErrors).toEqual({})
    expect(e.status).toBe(422)
  })

  it('tells the person how long to wait on 429, and ignores a bad Retry-After', () => {
    expect(errorFromResponse(429, {}, '30').message).toBe('Too many attempts. Please wait 30 seconds and try again.')
    expect(errorFromResponse(429, {}, '1').message).toBe('Too many attempts. Please wait 1 second and try again.')
    expect(errorFromResponse(429, {}, '1; drop table').message).toBe('Too many attempts. Please wait a moment and try again.')
    expect(errorFromResponse(429, {}, '30').retryAfterSeconds).toBe(30)
  })

  it('uses our own wording for 403 and 413 (never the backend\'s terse text)', () => {
    expect(errorFromResponse(403, { detail: 'Forbidden.' }).message).toBe("You don't have permission to do that.")
    expect(errorFromResponse(413, { detail: 'The request is too large.' }).message).toMatch(/too large/i)
  })

  it('has friendly fallbacks when there is no usable body', () => {
    expect(errorFromResponse(401, undefined).message).toBe('Please sign in to continue.')
    expect(errorFromResponse(404, null).message).toBe('We could not find that.')
    expect(errorFromResponse(400, 'not json').message).toMatch(/did not work/i)
    expect(errorFromResponse(400, { detail: { nested: true } }).message).toMatch(/did not work/i)
  })

  it('keeps the backend\'s login message (it is deliberately the same for every failure)', () => {
    expect(errorFromResponse(401, { detail: 'Invalid phone or password.' }).message).toBe('Invalid phone or password.')
  })
})

describe('errors with no answer at all', () => {
  it('reports a timeout', () => {
    const e = errorFromException(new DOMException('timed out', 'TimeoutError'))
    expect(e.status).toBe(0)
    expect(e.message).toMatch(/too long/i)
  })

  it('reports a cancelled request the same way', () => {
    expect(errorFromException(new DOMException('aborted', 'AbortError')).message).toMatch(/too long/i)
  })

  it('reports no connection for a network failure', () => {
    const e = errorFromException(new TypeError('Failed to fetch'))
    expect(e.status).toBe(0)
    expect(e.message).toMatch(/can't reach the server/i)
  })

  it('passes an ApiError through unchanged', () => {
    const original = new ApiError(409, 'x')
    expect(errorFromException(original)).toBe(original)
  })
})
