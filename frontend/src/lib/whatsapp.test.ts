import { describe, expect, it } from 'vitest'

import { safeWhatsAppLink } from './whatsapp'

const GOOD = 'https://wa.me/919876543210?text=Hello%20Mehul%2C%20your%20visit%20is%20tomorrow'

describe('safeWhatsAppLink', () => {
  it('accepts the link the server builds, unchanged in meaning', () => {
    expect(safeWhatsAppLink(GOOD)).toBe(GOOD)
  })
  it('accepts a link with no message', () => {
    expect(safeWhatsAppLink('https://wa.me/919876543210')).toBe('https://wa.me/919876543210')
  })
  it.each([null, undefined, ''])('gives nothing for %j', (value) => {
    expect(safeWhatsAppLink(value)).toBeNull()
  })
  it.each([
    ['another site', 'https://evil.example/919876543210?text=hi'],
    ['a look-alike host', 'https://wa.me.evil.example/919876543210?text=hi'],
    ['a host that only ends the same way', 'https://notwa.me/919876543210?text=hi'],
    ['a login in the address', 'https://wa.me@evil.example/919876543210?text=hi'],
    ['a login before the real host', 'https://user:pass@wa.me/919876543210?text=hi'],
    ['plain http', 'http://wa.me/919876543210?text=hi'],
    ['a script link', 'javascript:alert(1)'],
    ['a data link', 'data:text/html,<script>1</script>'],
    ['a port', 'https://wa.me:8443/919876543210?text=hi'],
    ['a second parameter', 'https://wa.me/919876543210?text=hi&redirect=evil'],
    ['a different parameter', 'https://wa.me/919876543210?app_absent=1'],
    ['a fragment', 'https://wa.me/919876543210?text=hi#x'],
    ['letters in the number', 'https://wa.me/9198765abcde?text=hi'],
    ['a number that is too short', 'https://wa.me/1234567?text=hi'],
    ['a number that is too long', 'https://wa.me/1234567890123456?text=hi'],
    ['a longer path', 'https://wa.me/919876543210/extra?text=hi'],
    ['a path trick', 'https://wa.me/../evil?text=hi'],
    ['a protocol-relative address', '//wa.me/919876543210?text=hi'],
    ['not a link at all', 'not a link'],
    ['a backslash trick', 'https://wa.me\\@evil.example/919876543210'],
  ])('refuses %s', (_name, link) => {
    expect(safeWhatsAppLink(link)).toBeNull()
  })
  it('refuses an absurdly long link', () => {
    expect(safeWhatsAppLink(`https://wa.me/919876543210?text=${'a'.repeat(5000)}`)).toBeNull()
  })
})
