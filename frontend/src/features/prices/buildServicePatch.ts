import { canonicalAmount } from '@/lib/decimal'

import type { Service, ServicePatch } from './api'
import type { ServiceFormValues } from './serviceSchema'

/** Only what changed, so an edit cannot overwrite something a colleague changed meanwhile. */
export function buildServicePatch(original: Service, typed: ServiceFormValues): ServicePatch {
  const patch: ServicePatch = {}
  if (typed.name !== original.name) patch.name = typed.name
  if (typed.pestType !== original.pest_type) patch.pest_type = typed.pestType as Service['pest_type']
  if (typed.rate !== canonicalAmount(original.rate_per_sqft)) patch.rate_per_sqft = typed.rate
  if (typed.warrantyMonths !== original.warranty_months) patch.warranty_months = typed.warrantyMonths
  if (typed.isActive !== original.is_active) patch.is_active = typed.isActive
  return patch
}
