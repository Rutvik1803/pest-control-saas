import { describe, expect, it } from 'vitest'

import { areaProblem, buildQuoteRequest, MAX_LINES, showArea, type QuoteLineInput } from './quoteInput'

const SERVICES = new Set(['1', '2'])
const line = (key: number, serviceId = '1', area = '1200'): QuoteLineInput => ({ key, serviceId, area })

describe('the area typed for a quote', () => {
  it('is fine while empty (not filled in yet) and for valid amounts', () => {
    for (const ok of ['', '  ', '1', '1200', '850.5', '850.50', '.5', '50000', '50000.00', '0.01']) expect(areaProblem(ok), ok).toBeNull()
  })
  it.each(['abc', '1,200', '12.345', '-5', '1e3', '12 00'])('says %j is not an amount', (bad) => {
    expect(areaProblem(bad)).toBe('invalid')
  })
  it('says zero is not an area', () => {
    expect(areaProblem('0')).toBe('zero')
    expect(areaProblem('0.00')).toBe('zero')
  })
  it('says more than 50,000 is too big (the server limit)', () => {
    expect(areaProblem('50000.01')).toBe('too-big')
    expect(areaProblem('999999')).toBe('too-big')
  })
})

describe('the request for the server', () => {
  it('is made only when every line is complete, with the area written canonically', () => {
    expect(buildQuoteRequest([line(1, '1', '1200'), line(2, '2', '850.5')], SERVICES, '')).toEqual({
      lines: [{ service_id: 1, area_sqft: '1200.00' }, { service_id: 2, area_sqft: '850.50' }],
    })
  })
  it('is not made while a line is missing its service or area, or has a bad area', () => {
    expect(buildQuoteRequest([line(1, '', '1200')], SERVICES, '')).toBeNull()
    expect(buildQuoteRequest([line(1, '1', '')], SERVICES, '')).toBeNull()
    expect(buildQuoteRequest([line(1, '1', 'abc')], SERVICES, '')).toBeNull()
    expect(buildQuoteRequest([line(1, '1', '0')], SERVICES, '')).toBeNull()
    expect(buildQuoteRequest([line(1, '1', '60000')], SERVICES, '')).toBeNull()
    expect(buildQuoteRequest([line(1), line(2, '', '500')], SERVICES, '')).toBeNull() // one bad line holds the whole quote back
  })
  it('is not made for a service that is no longer on the price list', () => {
    expect(buildQuoteRequest([line(1, '99', '1200')], SERVICES, '')).toBeNull()
  })
  it('is not made with no lines, or with more than the server accepts', () => {
    expect(buildQuoteRequest([], SERVICES, '')).toBeNull()
    expect(buildQuoteRequest(Array.from({ length: MAX_LINES + 1 }, (_, i) => line(i)), SERVICES, '')).toBeNull()
    expect(buildQuoteRequest(Array.from({ length: MAX_LINES }, (_, i) => line(i)), SERVICES, '')).not.toBeNull()
  })
  it('names a technician only when one is chosen', () => {
    expect(buildQuoteRequest([line(1)], SERVICES, '7')).toEqual({ lines: [{ service_id: 1, area_sqft: '1200.00' }], technician_id: 7 })
    expect(buildQuoteRequest([line(1)], SERVICES, '')).not.toHaveProperty('technician_id')
  })
  it('never works out a price: the request has no amounts', () => {
    expect(JSON.stringify(buildQuoteRequest([line(1)], SERVICES, ''))).not.toMatch(/total|amount|rate|price/i)
  })
})

describe('showing the server\'s area back', () => {
  it.each([['1200.00', '1,200'], ['850.50', '850.50'], ['123456.00', '1,23,456'], ['5.00', '5'], ['0.50', '0.50'], ['50000.00', '50,000']])('%s is %s', (server, shown) => {
    expect(showArea(server)).toBe(shown)
  })
})
