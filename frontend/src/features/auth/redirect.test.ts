import { describe, expect, it } from 'vitest'

import { roleHome, safeRedirect } from './redirect'

const FALLBACK = '/'

describe('where each role lands', () => {
  it('sends technicians to their day, everyone else to the home screen', () => {
    expect(roleHome('technician')).toBe('/today')
    expect(roleHome('owner')).toBe('/')
    expect(roleHome('staff')).toBe('/')
  })
})

describe('returning to the page someone was going to (and never to another site)', () => {
  it('accepts pages inside the app, as text or as a location', () => {
    expect(safeRedirect('/customers', FALLBACK)).toBe('/customers')
    expect(safeRedirect('/customers/7?tab=jobs#top', FALLBACK)).toBe('/customers/7?tab=jobs#top')
    expect(safeRedirect({ pathname: '/jobs', search: '?day=today', hash: '' }, FALLBACK)).toBe('/jobs?day=today')
  })

  it.each([
    ['a full address', 'https://evil.example/login'],
    ['a protocol-relative address', '//evil.example'],
    ['a backslash trick', '/\\evil.example'],
    ['a backslash later in the path', '/ok\\..\\evil'],
    ['javascript:', 'javascript:alert(1)'],
    ['a data: address', 'data:text/html,<script>alert(1)</script>'],
    ['no leading slash', 'customers'],
    ['an empty string', ''],
    ['a newline smuggled in', '/customers\n//evil.example'],
    ['a tab smuggled in', '/\t/evil.example'],
    ['a NUL character', '/customers\u0000'],
    ['the sign-in page itself (a loop)', '/login'],
    ['the sign-in page with a query', '/login?x=1'],
    ['an absurdly long address', '/' + 'a'.repeat(3000)],
  ])('ignores %s', (_name, value) => {
    expect(safeRedirect(value, FALLBACK)).toBe(FALLBACK)
  })

  it.each([[null], [undefined], [42], [{}], [{ pathname: 5 }], [['/customers']], [{ pathname: '//evil.example' }]])(
    'ignores a value of the wrong kind: %j',
    (value) => {
      expect(safeRedirect(value, FALLBACK)).toBe(FALLBACK)
    },
  )

  it('uses the fallback it is given', () => {
    expect(safeRedirect('//evil.example', '/today')).toBe('/today')
  })
})
