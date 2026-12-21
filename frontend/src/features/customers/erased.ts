import type { Customer } from './api'

/**
 * A customer whose personal details were erased on request keeps their jobs and bills (the business must keep its
 * accounts), but the server replaces the name with "Erased customer #id" and empties the phone. Nothing else can be
 * edited or sent to them, so the screens say so instead of offering buttons that cannot work.
 */
export function isErased(customer: Pick<Customer, 'name' | 'phone'>): boolean {
  return customer.phone === '' && /^Erased customer #\d+$/.test(customer.name)
}

export const ERASED_MESSAGE = "This customer's personal details were erased at their request. Their jobs and bills are kept for your records."
