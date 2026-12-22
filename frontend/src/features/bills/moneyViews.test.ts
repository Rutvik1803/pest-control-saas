import { describe, expect, it } from 'vitest'

import { DEFAULT_VIEW, MONEY_EMPTY, MONEY_HELP, MONEY_LABELS, MONEY_VIEWS, readView, writeView } from './moneyViews'

describe('the Money page views', () => {
  it('has three, in a sensible order, each with words for the label, the help and the empty state', () => {
    expect(MONEY_VIEWS).toEqual(['collect', 'bill', 'paid'])
    for (const view of MONEY_VIEWS) {
      expect(MONEY_LABELS[view]).not.toBe('')
      expect(MONEY_HELP[view]).not.toBe('')
      expect(MONEY_EMPTY[view]).not.toBe('')
    }
    expect(MONEY_LABELS).toEqual({ collect: 'To collect', bill: 'To bill', paid: 'Paid' })
  })
  it('starts on what is owed', () => {
    expect(DEFAULT_VIEW).toBe('collect')
    expect(readView(new URLSearchParams(''))).toBe('collect')
  })
  it.each(['collect', 'bill', 'paid'])('reads ?view=%s', (view) => {
    expect(readView(new URLSearchParams(`view=${view}`))).toBe(view)
  })
  it.each(['', 'bogus', 'BILL', '<script>', 'collect,bill', ' paid'])('falls back to the default for the odd address ?view=%s', (raw) => {
    expect(readView(new URLSearchParams({ view: raw }))).toBe('collect')
  })
  it('writes nothing for the default, and the view otherwise', () => {
    expect(writeView('collect').toString()).toBe('')
    expect(writeView('bill').toString()).toBe('view=bill')
    expect(writeView('paid').toString()).toBe('view=paid')
  })
})
