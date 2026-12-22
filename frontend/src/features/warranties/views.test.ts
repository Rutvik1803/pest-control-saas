import { describe, expect, it } from 'vitest'

import { DEFAULT_VIEW, MAX_SEARCH, readSearch, readView, VIEW_EMPTY, VIEW_HELP, VIEW_LABELS, VIEW_STATUS, WARRANTY_VIEWS, writeParams } from './views'

describe('warranty views', () => {
  it('each view asks the server for its own filter', () => {
    expect(VIEW_STATUS).toEqual({ all: 'all', running: 'covered', ending: 'expiring', ended: 'expired' })
  })

  it('every view has a label, a help line and an empty message', () => {
    for (const view of WARRANTY_VIEWS) {
      expect(VIEW_LABELS[view]).toBeTruthy()
      expect(VIEW_HELP[view]).toBeTruthy()
      expect(VIEW_EMPTY[view]).toBeTruthy()
    }
  })

  it('reads the view from the address, and falls back to All for anything unexpected', () => {
    expect(readView(new URLSearchParams('view=ending'))).toBe('ending')
    expect(readView(new URLSearchParams('view=ended'))).toBe('ended')
    for (const odd of ['', 'ENDING', 'covered', 'expiring', '<script>', 'ending&view=all', ' ending']) {
      expect(readView(new URLSearchParams({ view: odd }))).toBe(DEFAULT_VIEW)
    }
    expect(readView(new URLSearchParams())).toBe(DEFAULT_VIEW)
  })

  it('reads the search from the address, at most what the server accepts', () => {
    expect(readSearch(new URLSearchParams('q=mehul'))).toBe('mehul')
    expect(readSearch(new URLSearchParams())).toBe('')
    expect(readSearch(new URLSearchParams({ q: 'x'.repeat(500) }))).toHaveLength(MAX_SEARCH)
  })

  it('writes only what is not the default, and encodes the search', () => {
    expect(writeParams('all', '').toString()).toBe('')
    expect(writeParams('ending', '').toString()).toBe('view=ending')
    expect(writeParams('all', 'mehul').toString()).toBe('q=mehul')
    expect(writeParams('ended', '100% & x=1').toString()).toBe('view=ended&q=100%25+%26+x%3D1')
    expect(readSearch(writeParams('all', '100% & x=1'))).toBe('100% & x=1') // survives the round trip
  })
})
