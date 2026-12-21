import { describe, expect, it } from 'vitest'

import type { Service } from './api'
import { buildServicePatch } from './buildServicePatch'
import type { ServiceFormValues } from './serviceSchema'

const saved: Service = { id: 3, name: 'Cockroach - drilling', pest_type: 'cockroach', rate_per_sqft: '2.50', warranty_months: 24, is_active: true }
const typed = (over: Partial<ServiceFormValues> = {}): ServiceFormValues => ({ name: 'Cockroach - drilling', pestType: 'cockroach', rate: '2.50', warrantyMonths: 24, isActive: true, ...over })

describe('what a price-list edit sends', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildServicePatch(saved, typed())).toEqual({})
  })
  it('sends only what changed', () => {
    expect(buildServicePatch(saved, typed({ rate: '3.00' }))).toEqual({ rate_per_sqft: '3.00' })
    expect(buildServicePatch(saved, typed({ name: 'Cockroach - gel' }))).toEqual({ name: 'Cockroach - gel' })
    expect(buildServicePatch(saved, typed({ warrantyMonths: 12 }))).toEqual({ warranty_months: 12 })
    expect(buildServicePatch(saved, typed({ pestType: 'termite' }))).toEqual({ pest_type: 'termite' })
    expect(buildServicePatch(saved, typed({ isActive: false }))).toEqual({ is_active: false })
  })
  it('compares a rate as an amount, not as text: "2.5" and "2.50" are the same price', () => {
    expect(buildServicePatch({ ...saved, rate_per_sqft: '2.5' }, typed({ rate: '2.50' }))).toEqual({})
    expect(buildServicePatch({ ...saved, rate_per_sqft: '2.50' }, typed({ rate: '2.51' }))).toEqual({ rate_per_sqft: '2.51' })
  })
  it('can send several changes together', () => {
    expect(buildServicePatch(saved, typed({ rate: '4.00', isActive: false }))).toEqual({ rate_per_sqft: '4.00', is_active: false })
  })
})
