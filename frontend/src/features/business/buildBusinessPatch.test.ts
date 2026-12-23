import { describe, expect, it } from 'vitest'

import type { Business } from './api'
import { buildBusinessPatch, inputFromBusiness } from './buildBusinessPatch'
import type { BusinessFormValues } from './businessSchema'

const saved: Business = { name: 'Shah Pest Control', phone: '9876543210', address: '12 Shyamal Society', upi_id: 'shahpest@okaxis', warranty_terms: 'Covers the treated area.' }
const same: BusinessFormValues = { name: 'Shah Pest Control', phone: '9876543210', address: '12 Shyamal Society', upiId: 'shahpest@okaxis', warrantyTerms: 'Covers the treated area.' }

describe('inputFromBusiness', () => {
  it('shows saved details, and an empty box for anything not set', () => {
    expect(inputFromBusiness(saved)).toEqual({ name: 'Shah Pest Control', phone: '9876543210', address: '12 Shyamal Society', upiId: 'shahpest@okaxis', warrantyTerms: 'Covers the treated area.' })
    expect(inputFromBusiness({ name: 'X', phone: null, address: null, upi_id: null, warranty_terms: null })).toEqual({ name: 'X', phone: '', address: '', upiId: '', warrantyTerms: '' })
  })
})

describe('buildBusinessPatch', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildBusinessPatch(saved, same)).toEqual({})
  })
  it('sends only what changed', () => {
    expect(buildBusinessPatch(saved, { ...same, name: 'Shah Pest Care' })).toEqual({ name: 'Shah Pest Care' })
    expect(buildBusinessPatch(saved, { ...same, upiId: 'new@ybl' })).toEqual({ upi_id: 'new@ybl' })
    expect(buildBusinessPatch(saved, { ...same, phone: '9000000001', address: 'New address' })).toEqual({ phone: '9000000001', address: 'New address' })
  })
  it('an emptied detail is sent as null, which clears it', () => {
    expect(buildBusinessPatch(saved, { ...same, phone: '', address: '', upiId: '', warrantyTerms: '' })).toEqual({ phone: null, address: null, upi_id: null, warranty_terms: null })
  })
  it('emptying something that is already empty is not a change', () => {
    const none: Business = { name: 'X', phone: null, address: null, upi_id: null, warranty_terms: null }
    expect(buildBusinessPatch(none, { name: 'X', phone: '', address: '', upiId: '', warrantyTerms: '' })).toEqual({})
  })
  it('a stray space around a detail is not a change, and what is sent is tidy', () => {
    expect(buildBusinessPatch(saved, { ...same, address: '  12 Shyamal Society  ', warrantyTerms: 'Covers the treated area.\n' })).toEqual({})
    expect(buildBusinessPatch(saved, { ...same, address: '  New  ' })).toEqual({ address: 'New' })
  })
  it('the name is never sent as null', () => {
    expect(buildBusinessPatch(saved, { ...same, name: 'Other' })).toEqual({ name: 'Other' })
    expect('name' in buildBusinessPatch(saved, same)).toBe(false)
  })
  it('does not touch another detail when one changes (a colleague\'s change survives)', () => {
    const patch = buildBusinessPatch(saved, { ...same, phone: '9000000001' })
    expect(Object.keys(patch)).toEqual(['phone'])
  })
})
