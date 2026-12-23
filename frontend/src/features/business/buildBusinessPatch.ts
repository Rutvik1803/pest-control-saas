import type { Business, BusinessPatch } from './api'
import type { BusinessFormInput, BusinessFormValues } from './businessSchema'

/** What the form starts with: the saved details, with an empty box for anything not set. */
export function inputFromBusiness(business: Business): BusinessFormInput {
  return { name: business.name, phone: business.phone ?? '', address: business.address ?? '', upiId: business.upi_id ?? '', warrantyTerms: business.warranty_terms ?? '' }
}

/**
 * Compares what was typed with what is saved and returns ONLY what changed, so a colleague's change made meanwhile is not
 * overwritten. An optional detail that was emptied becomes `null`, which tells the server to clear it. The server trims the
 * name, address and terms too, so a stray space is not a change.
 */
export function buildBusinessPatch(original: Business, typed: BusinessFormValues): BusinessPatch {
  const patch: BusinessPatch = {}
  if (typed.name !== original.name) patch.name = typed.name
  const optional = [
    ['phone', 'phone', typed.phone],
    ['address', 'address', typed.address],
    ['upi_id', 'upi_id', typed.upiId],
    ['warranty_terms', 'warranty_terms', typed.warrantyTerms],
  ] as const
  for (const [field, , value] of optional) {
    const now = value.trim() === '' ? null : value.trim()
    if (now !== original[field]) patch[field] = now
  }
  return patch
}
