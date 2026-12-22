import type { PaymentMethod } from './api'

/** The ways a customer can have paid, in the words people use, in the order they are offered. */
export const METHODS: readonly { value: PaymentMethod; button: string; paid: string }[] = [
  { value: 'cash', button: 'Paid in cash', paid: 'in cash' },
  { value: 'upi', button: 'Paid by UPI', paid: 'by UPI' },
  { value: 'other', button: 'Paid another way', paid: 'another way' },
]

/** "in cash", "by UPI", "another way". */
export function paidWords(method: PaymentMethod | null | undefined): string {
  return METHODS.find((m) => m.value === method)?.paid ?? 'another way'
}
