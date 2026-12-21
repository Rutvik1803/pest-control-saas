import { describe, expect, it } from 'vitest'

import type { Customer } from './api'
import { buildPatch } from './buildPatch'
import type { CustomerFormValues } from './customerSchema'

const saved: Customer = {
  id: 7, name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society', notes: 'Prefers mornings',
  whatsapp_opt_out: false, created_at: '2026-12-01T10:00:00Z',
}
const typed = (over: Partial<CustomerFormValues> = {}): CustomerFormValues => ({
  name: 'Mehul Shah', phone: '9876543210', area: 'Satellite', address: '12 Shyamal Society', notes: 'Prefers mornings', whatsappOptOut: false, ...over,
})

describe('what an edit sends', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildPatch(saved, typed())).toEqual({})
  })
  it('sends only the field that changed', () => {
    expect(buildPatch(saved, typed({ phone: '9000000001' }))).toEqual({ phone: '9000000001' })
    expect(buildPatch(saved, typed({ name: 'Mehul S. Shah' }))).toEqual({ name: 'Mehul S. Shah' })
    expect(buildPatch(saved, typed({ area: 'Bopal', notes: 'Call first' }))).toEqual({ area: 'Bopal', notes: 'Call first' })
  })
  it('turns an emptied optional field into null, which clears it on the server', () => {
    expect(buildPatch(saved, typed({ area: '', address: '   ', notes: '' }))).toEqual({ area: null, address: null, notes: null })
  })
  it('does not call an empty field a change when it was already empty', () => {
    const bare = { ...saved, area: null, address: null, notes: null }
    expect(buildPatch(bare, typed({ area: '', address: '', notes: '' }))).toEqual({})
  })
  it('does not treat stray spaces as a change, and sends the trimmed text', () => {
    expect(buildPatch(saved, typed({ area: ' Satellite ' }))).toEqual({})
    expect(buildPatch(saved, typed({ area: '  Bopal  ' }))).toEqual({ area: 'Bopal' })
  })
  it('never sends the WhatsApp choice: it has its own button', () => {
    expect(buildPatch(saved, typed({ whatsappOptOut: true }))).toEqual({})
  })
  it('can fill a field that was empty', () => {
    const bare = { ...saved, address: null }
    expect(buildPatch(bare, typed({ address: '4 Lake View' }))).toEqual({ address: '4 Lake View' })
  })
})
