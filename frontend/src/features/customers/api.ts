import { client, unwrap } from '@/api/client'
import type { components } from '@/api/schema'

export type Customer = components['schemas']['CustomerOut']
export type NewCustomer = components['schemas']['CustomerIn']

/** The server returns customers 50 at a time. */
export const PAGE_SIZE = 50

/** Customers A to Z; with `q`, those whose name or area contains it, or whose phone contains the digits. */
export function listCustomers(params: { q: string; offset: number; limit?: number; signal?: AbortSignal }): Promise<Customer[]> {
  return unwrap(
    client.GET('/customers', {
      params: { query: { q: params.q || undefined, offset: params.offset, limit: params.limit ?? PAGE_SIZE } },
      signal: params.signal,
    }),
  )
}

export function createCustomer(values: NewCustomer): Promise<Customer> {
  return unwrap(client.POST('/customers', { body: values }))
}
