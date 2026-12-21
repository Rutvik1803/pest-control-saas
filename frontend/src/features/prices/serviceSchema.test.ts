import { describe, expect, it } from 'vitest'

import { serviceSchema } from './serviceSchema'

const good = { name: 'Cockroach - drilling', pestType: 'cockroach', rate: '2.50', warrantyMonths: '24', isActive: true }
const run = (over: Record<string, unknown> = {}) => serviceSchema.safeParse({ ...good, ...over })
const messages = (over: Record<string, unknown>) => {
  const r = run(over)
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
}

describe('service form rules', () => {
  it('accepts a good service and returns exact values', () => {
    const r = run()
    expect(r.success && r.data).toEqual({ name: 'Cockroach - drilling', pestType: 'cockroach', rate: '2.50', warrantyMonths: 24, isActive: true })
  })

  describe('name', () => {
    it('is needed, trimmed, and at most 100 characters', () => {
      expect(messages({ name: '' }).join()).toMatch(/name: Enter the name of the service/)
      expect(messages({ name: '   ' }).join()).toMatch(/name: Enter the name of the service/)
      const r = run({ name: '  Termite  ' })
      expect(r.success && r.data.name).toBe('Termite')
      expect(messages({ name: 'x'.repeat(100) })).toEqual([])
      expect(messages({ name: 'x'.repeat(101) }).join()).toMatch(/at most 100/)
    })
    it('refuses characters the server cannot store', () => {
      expect(messages({ name: 'Bad\u0000name' }).join()).toMatch(/cannot be saved/)
    })
  })

  describe('what it treats', () => {
    it.each(['cockroach', 'termite', 'rodent', 'other'])('accepts %s', (pestType) => {
      expect(messages({ pestType })).toEqual([])
    })
    it.each(['', 'ants', 'COCKROACH'])('refuses %j', (pestType) => {
      expect(messages({ pestType }).join()).toMatch(/pestType/)
    })
  })

  describe('rate', () => {
    it.each([['2.5', '2.50'], ['2.50', '2.50'], ['0', '0.00'], ['1000', '1000.00'], ['1000.00', '1000.00'], ['.5', '0.50'], [' 7 ', '7.00'], ['0.01', '0.01']])(
      'accepts %j and sends it as %s',
      (rate, sent) => {
        const r = run({ rate })
        expect(r.success && r.data.rate).toBe(sent)
      },
    )
    it.each(['', 'abc', '2,50', '1,000', '2.505', '-1', '1e3', '₹2', '2 5', 'NaN'])('refuses %j with a plain message', (rate) => {
      expect(messages({ rate }).join()).toMatch(/rate: Enter a rate such as 2.50/)
    })
    it.each(['1000.01', '1001', '99999'])('refuses %j as too high', (rate) => {
      expect(messages({ rate }).join()).toMatch(/at most ₹1,000 per sq ft/)
    })
  })

  describe('warranty months', () => {
    it.each([['0', 0], ['1', 1], ['24', 24], ['120', 120], [' 24 ', 24], ['007', 7]])('accepts %j as %i', (months, value) => {
      const r = run({ warrantyMonths: months })
      expect(r.success && r.data.warrantyMonths).toBe(value)
    })
    it.each(['', 'abc', '1.5', '-1', '1e2', '2,4', '1000'])('refuses %j as not whole months', (months) => {
      expect(messages({ warrantyMonths: months }).join()).toMatch(/warrantyMonths: Enter whole months/)
    })
    it('refuses more than 120 months', () => {
      expect(messages({ warrantyMonths: '121' }).join()).toMatch(/at most 120 months/)
    })
  })
})
