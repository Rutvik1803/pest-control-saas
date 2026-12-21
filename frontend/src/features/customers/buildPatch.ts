import type { Customer, CustomerPatch } from './api'
import type { CustomerFormValues } from './customerSchema'

/**
 * Compares what was typed with what is saved and returns ONLY what changed. Fewer fields sent means fewer chances to
 * overwrite something someone else just changed, and a clean record of what was edited.
 * An optional field (area, address, notes) that was emptied becomes `null`, which tells the server to clear it.
 */
export function buildPatch(original: Customer, typed: CustomerFormValues): CustomerPatch {
  const patch: CustomerPatch = {}
  if (typed.name !== original.name) patch.name = typed.name
  if (typed.phone !== original.phone) patch.phone = typed.phone
  for (const field of ['area', 'address', 'notes'] as const) {
    const trimmed = typed[field].trim() // the server trims too, so a stray space is not a change
    const now = trimmed === '' ? null : trimmed
    if (now !== original[field]) patch[field] = now
  }
  return patch
}
